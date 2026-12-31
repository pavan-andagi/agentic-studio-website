/*
 * GET /api/film?id=<the film's id>         links to watch and to download it
 * GET /api/film?id=<the film's id>&v=1     the same for an earlier version
 * DELETE /api/film?id=<the film's id>      deletes it, with its project
 *
 * The only part of this website that runs on a server (Vercel starts it for
 * each request). The finished films are in a private S3 bucket, so a browser
 * cannot simply open one. The links work for an hour, and only a film's owner
 * gets them:
 *
 * 1. The browser sends who is signed in, in the `Authorization` header.
 * 2. Supabase is asked for the film with that same header. Its rules only
 *    give people their own films, so for anybody else there is nothing.
 * 3. AWS lends this function a role that may read and delete films. There is
 *    no AWS key in this project: Vercel proves to AWS which website is asking.
 * 4. The links are signed with that role and sent back as JSON.
 */
import {
  DeleteObjectCommand,
  GetObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { awsCredentialsProvider } from '@vercel/oidc-aws-credentials-provider';

/* The same two public values as in src/studio.ts. */
const SUPABASE = 'https://amkyysfacbxcfpuwnsoo.supabase.co';
const KEY = 'sb_publishable_eLjNAEhRon0RNQqtUQHluA_XNm6ld14';

/** How long a link works, in seconds. */
const HOUR = 3600;

/** What this function reads from a row of the jobs table. */
interface Row {
  status: string;
  progress: {
    project?: string;
    state?: string;
    film?: { key?: string; wait?: boolean };
    versions?: { key?: string }[];
  } | null;
}

/**
 * An answer that no browser or server on the way keeps.
 * @param status 200 when it worked, 4xx for the asker's fault, 5xx for ours.
 */
function answer(status: number, body: object) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

/** Asks Supabase in the name of whoever is signed in. */
function database(who: string, path: string, body?: object) {
  return fetch(`${SUPABASE}/rest/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      apikey: KEY,
      Authorization: who,
      'Content-Type': 'application/json',
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

/**
 * What both kinds of request need: is everything set, whose film is it, and
 * the way into S3. Gives back an answer when something is not right.
 */
async function open(request: Request) {
  const { FILMS_BUCKET, FILMS_REGION, FILMS_ROLE } = process.env;
  if (!FILMS_BUCKET || !FILMS_REGION || !FILMS_ROLE) {
    /* Only the names that are missing, never a value. */
    const missing = Object.entries({ FILMS_BUCKET, FILMS_REGION, FILMS_ROLE })
      .filter(([, value]) => !value)
      .map(([name]) => name)
      .join(', ');
    return answer(503, {
      error: `The website cannot reach the film storage. Missing on Vercel: ${missing}. Add this for Production, then deploy again.`,
    });
  }

  const id = new URL(request.url).searchParams.get('id') || '';
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
    return answer(400, { error: 'This is not the id of a film.' });
  const who = request.headers.get('authorization') || '';
  if (!/^Bearer [\w.-]+$/.test(who))
    return answer(401, { error: 'Sign in first.' });

  const r = await database(
    who,
    `jobs?id=eq.${id}&kind=eq.film&select=status,progress`,
  );
  if (r.status === 401) return answer(401, { error: 'Sign in again.' });
  if (!r.ok) return answer(502, { error: 'The database did not answer.' });
  const rows: Row[] = await r.json();
  if (!rows[0]) return answer(404, { error: 'There is no such film.' });

  /* Made anew each time: a signed link ends when the borrowed role does, so
     an old role would give a short link. */
  const s3 = new S3Client({
    region: FILMS_REGION,
    credentials: awsCredentialsProvider({
      roleArn: FILMS_ROLE,
      clientConfig: { region: FILMS_REGION },
    }),
  });
  return { id, who, row: rows[0], s3, Bucket: FILMS_BUCKET };
}

/** For the log on Vercel. The browser gets no details of AWS. */
function refused(id: string, e: unknown) {
  console.error('film', id, e);
  return answer(
    502,
    (e as Error).name === 'AccessDenied'
      ? {
          error:
            'The website may not delete in your film storage yet. Update the AWS stack with setup/aws.yaml, then try again. Nothing was deleted.',
        }
      : {
          error:
            'AWS did not lend the website its role. Check FILMS_ROLE, and the team and project names in the AWS stack.',
        },
  );
}

/** Vercel calls this for every GET request to /api/film. */
export async function GET(request: Request) {
  const o = await open(request);
  if (o instanceof Response) return o;
  const p = o.row.progress || {};
  const v = +(new URL(request.url).searchParams.get('v') || 0);
  const key = v ? p.versions?.[v - 1]?.key : p.film?.key;
  if (!key) return answer(404, { error: 'There is no such film.' });

  try {
    const film = { Bucket: o.Bucket, Key: key };
    const name =
      (p.project || 'film').replace(/[^\w-]/g, '_') +
      (v || p.versions?.length ? `_v${v || p.versions!.length + 1}` : '');
    const [watch, download] = await Promise.all([
      getSignedUrl(o.s3, new GetObjectCommand(film), { expiresIn: HOUR }),
      getSignedUrl(
        o.s3,
        new GetObjectCommand({
          ...film,
          ResponseContentDisposition: `attachment; filename="${name}.mp4"`,
        }),
        { expiresIn: HOUR },
      ),
    ]);
    return answer(200, { watch, download });
  } catch (e) {
    return refused(o.id, e);
  }
}

/**
 * Vercel calls this for every DELETE request to /api/film. First the files,
 * then the row: when something goes wrong in between, the film is still in
 * the library and can be deleted again.
 */
export async function DELETE(request: Request) {
  const o = await open(request);
  if (o instanceof Response) return o;
  const p = o.row.progress || {};
  const rests =
    o.row.status === 'done' ||
    o.row.status === 'failed' ||
    ['waiting', 'stopped', 'broken'].includes(p.state || '');
  if (!rests || p.film?.wait)
    return answer(409, {
      error: 'Something is still being done to this film. Try again later.',
    });

  const keys = [p.film, ...(p.versions || [])]
    .map((f) => f?.key)
    .concat(p.project ? `projects/${p.project}.tar` : [])
    .filter((k): k is string => !!k);
  try {
    for (const Key of keys)
      await o.s3.send(new DeleteObjectCommand({ Bucket: o.Bucket, Key }));
  } catch (e) {
    return refused(o.id, e);
  }
  const r = await database(o.who, 'rpc/forget', { job: o.id });
  const left = r.ok ? await r.json() : null;
  if (!left)
    return answer(502, {
      error: 'The database did not delete it. Try again in a minute.',
    });
  return answer(200, left);
}
