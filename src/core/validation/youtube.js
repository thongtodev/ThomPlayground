/** Pure YouTube URL parser used by the settings validator and radio preview. */
export function youtubeEmbed(url){
 try{
  const u=new URL(url);const host=u.hostname.replace(/^www\./,'').toLowerCase();
  if(host==='youtube.com'||host==='m.youtube.com'||host==='music.youtube.com'){
   const list=u.searchParams.get('list');if(list&&/^[\w-]{10,}$/.test(list))return `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(list)}`;
   const id=u.searchParams.get('v')||(u.pathname.startsWith('/shorts/')?u.pathname.split('/')[2]:u.pathname.startsWith('/embed/')?u.pathname.split('/')[2]:'');
   if(id&&/^[\w-]{11}$/.test(id))return `https://www.youtube-nocookie.com/embed/${id}`;
  }
  if(host==='youtu.be'){const list=u.searchParams.get('list');if(list&&/^[\w-]{10,}$/.test(list))return `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(list)}`;const id=u.pathname.slice(1);if(/^[\w-]{11}$/.test(id))return `https://www.youtube-nocookie.com/embed/${id}`;}
 }catch{}return '';
}
