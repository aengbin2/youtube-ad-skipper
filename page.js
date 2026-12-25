// 유튜브 플레이어 기능을 직접 부르기 위해 유튜브 페이지 쪽에서 실행됩니다.
// 광고를 건너뛸 수 없을 때, 보던 위치에서 영상을 다시 불러옵니다.
document.addEventListener('yt-ad-skipper-reload', () => {
  const player = document.querySelector('#movie_player');
  const videoId = new URLSearchParams(location.search).get('v');
  if (location.pathname !== '/watch' || !videoId || !player?.loadVideoById) return;
  // 광고 중에도 getCurrentTime()은 본 영상의 위치를 돌려줍니다.
  const live = player.getVideoData?.()?.isLive;
  player.loadVideoById(live ? { videoId } : { videoId, startSeconds: player.getCurrentTime() || 0 });
});
