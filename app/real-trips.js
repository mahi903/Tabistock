// 旅の記事（旅程）に付ける「本物の地形の立体地図」の対応表。
// 記事ID → { k: 立体地図のキー（real3d.js の REAL）, day: 何日目のDAYの下に出すか, label: 開くボタンの文字, cap: 下に出す説明（なくてよい） }
// ここを書きかえたら、real3d.js と articles/view.html の「real-trips.js?v=」の数字を上げる
export const REAL_TRIPS = {
  jvGhTAn9ogibcKPDw327: { k: "bigalmaty", day: 9, label: "Big Almaty Lakeのモデルを見る" },   // 中央アジア2週間：DAY 9 Big Almaty Lake
};
export const tripReal = (id) => REAL_TRIPS[id] || null;
