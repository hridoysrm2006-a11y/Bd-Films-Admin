// TMDb Read Access Token. This client-side value is visible to anyone who can access this public site.
const TMDB_TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiI0ZGMzZDZiMjY4ZGZmZmJhN2MzMGQxZDllNTcxNTNmZSIsIm5iZiI6MTc4MjU1MTgyNy43MDg5OTk5LCJzdWIiOiI2YTNmOTUxMzIwYzBiYTU4ZGE2N2ZkYTYiLCJzY29wZXMiOlsiYXBpX3JlYWQiXSwidmVyc2lvbiI6MX0.0JdoYYWO_KRW_CiOPrkNun3L4fZ65y3aCFvizbxF72I";
const API = "https://api.themoviedb.org/3";
export const imageUrl = path => path ? "https://image.tmdb.org/t/p/w500"+path : "";
async function request(path) {
  const res = await fetch(API+path,{headers:{Authorization:"Bearer "+TMDB_TOKEN,accept:"application/json"}});
  if(!res.ok) throw new Error("TMDb request failed ("+res.status+"). Check token and TMDb access.");
  return res.json();
}
export async function searchMovies(query,page=1) {
  return request("/search/movie?query="+encodeURIComponent(query)+"&include_adult=false&language=en-US&page="+page);
}
export async function discoverMovies(kind="popular",page=1) {
  const paths={popular:"/movie/popular",trending:"/trending/movie/week",top_rated:"/movie/top_rated",upcoming:"/movie/upcoming"};
  return request((paths[kind]||paths.popular)+"?language=en-US&page="+page);
}
export async function movieDetails(id) {
  return request("/movie/"+encodeURIComponent(id)+"?language=en-US");
}
export function movieToContent(m,streamUrl="") {
  return {
    title:m.title||m.original_title||"Untitled",
    type:"movie",
    posterUrl:imageUrl(m.poster_path),
    bannerUrl:imageUrl(m.backdrop_path),
    year:(m.release_date||"").slice(0,4),
    rating:m.vote_average ? Number(m.vote_average).toFixed(1) : "",
    duration:m.runtime ? m.runtime+" min" : "",
    genres:(m.genres||[]).map(g=>g.name).join(", ") || "",
    languages:m.original_language ? m.original_language.toUpperCase() : "",
    ottPlatform:"",
    streamUrl,
    downloadUrl:"",
    description:m.overview||"",
    isPinned:false,
    isRecentlyUploaded:true,
    isVisible:true,
    tmdbId:String(m.id),
    tmdbType:"movie"
  };
}
