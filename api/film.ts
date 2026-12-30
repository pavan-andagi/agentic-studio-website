/*
 * GET /api/film?id=<the film's id>
 *
 * The only part of this website that runs on a server (Vercel starts it for
 * each request). The finished films are in a private S3 bucket, so a browser
 * cannot simply open one. This makes two links that work for an hour, one to
 * watch the film and one to download it, and only for its owner:
 *
 * 1. The browser sends who is signed in, in the `Authorization` header.
 * 2. Supabase is asked for the film with that same header. Its rules only
 *    give people their own films, so for anybody else there is nothing.
 * 3. AWS lends this function a role that may only read films. There is no AWS
 *    key in this project: Vercel proves to AWS which website is asking.
 * 4. The links are signed with that role and sent back as JSON.
 */
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { awsCredentialsProvider } from '@vercel/oidc-aws-credentials-provider';

/* The same two public values as in src/studio.ts. */
const SUPABASE = 'https://amkyysfacbxcfpuwnsoo.supabase.co';
const KEY = 'sb_publishable_eLjNAEhRon0RNQqtUQHluA_XNm6ld14';

/** How long a link works, in seconds. */
const HOUR = 3600;

/** What this function reads from a row of the jobs table. */
interface Row {
  progress: { project?: string; film?: { key?: string } } | null;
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

/** Vercel calls this for every GET request to /api/film. */
export async function GET(request: Request) {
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

  const r = await fetch(
    `${SUPABASE}/rest/v1/jobs?id=eq.${id}&kind=eq.film&select=progress`,
    { headers: { apikey: KEY, Authorization: who } },
  );
  if (r.status === 401) return answer(401, { error: 'Sign in again.' });
  if (!r.ok) return answer(502, { error: 'The database did not answer.' });
  const rows: Row[] = await r.json();
  const progress = rows[0] && rows[0].progress;
  const key = progress && progress.film && progress.film.key;
  if (!key) return answer(404, { error: 'There is no such film.' });

  try {
    /* Made anew each time: a signed link ends when the borrowed role does,
       so an old role would give a short link. */
    const s3 = new S3Client({
      region: FILMS_REGION,
      credentials: awsCredentialsProvider({
        roleArn: FILMS_ROLE,
        clientConfig: { region: FILMS_REGION },
      }),
    });
    const film = { Bucket: FILMS_BUCKET, Key: key };
    const name = (progress.project || 'film').replace(/[^\w-]/g, '_');
    const [watch, download] = await Promise.all([
      getSignedUrl(s3, new GetObjectCommand(film), { expiresIn: HOUR }),
      getSignedUrl(
        s3,
        new GetObjectCommand({
          ...film,
          ResponseContentDisposition: `attachment; filename="${name}.mp4"`,
        }),
        { expiresIn: HOUR },
      ),
    ]);
    return answer(200, { watch, download });
  } catch (e) {
    /* For the log on Vercel. The browser gets no details of AWS. */
    console.error('film', id, e);
    return answer(502, {
      error:
        'AWS did not lend the website its role. Check FILMS_ROLE, and the team and project names in the AWS stack.',
    });
  }
}
