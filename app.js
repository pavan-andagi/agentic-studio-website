(function () {
  var input = document.getElementById('split');
  var box = document.querySelector('.compare');
  if (!input || !box) return;
  function paint() { box.style.setProperty('--split', input.value + '%'); }
  input.addEventListener('input', paint);
  paint();
})();
