/* 상단 메뉴 공통: 웹(GitHub Pages)으로 열렸을 때 프로그램 다운로드 버튼을 보여줘요 */
(function () {
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var ZIP = 'https://github.com/skh9301/db-migration-kit/releases/latest/download/DbSchemaTool-offline.zip';
  document.documentElement.classList.toggle('web', !local);
  var wrap = document.querySelector('.appnav .wrap');
  if (!wrap || local) return;
  var a = document.createElement('a');
  a.className = 'navdl';
  a.href = ZIP;
  a.textContent = '⬇ 프로그램 다운로드 (Windows)';
  a.title = 'DB 접속이 필요한 기능(DB 옮기기, DB에서 정의서 채우기)은 프로그램에서 돼요. 압축을 풀고 DbSchemaTool.exe를 실행하세요.';
  wrap.appendChild(a);
  // 웹에서는 변환기가 첫 화면(index.html)이에요
  var conv = document.querySelectorAll('.appnav a[href="converter.html"]');
  for (var i = 0; i < conv.length; i++) conv[i].href = './';
  var move = document.querySelectorAll('.appnav a[href="index.html"]');
  for (var j = 0; j < move.length; j++) move[j].href = 'move.html';
})();
