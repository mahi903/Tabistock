// 費用の見出し（アプリ・投稿画面・ウェブの記事で共通）
// 周遊の一部を1本にした記事は「この旅の費用（周遊の一部）」。それ以外で、
// 行きと帰りの航空券が両方載っている旅は「この旅の費用」、そうでない旅は「この旅の費用（現地滞在費）」。
// 日本発に限らない。帰りの行き先が出発地とちがってもよい（例：バリ島→パース、パース→大阪）。
// 別ファイルにしている理由：tabistock-render.js に足すと、公開直後に古いキャッシュと組み合わさってアプリが起動しないことがあるため。
import { isDomestic, costTotalOf } from "./tabistock-render.js";
// 日本の発着地（出発地・到着地は自由入力なので、名前で見分ける。成田発・関空着なども往復とみなすため）
const JP_PORT=/日本|東京|成田|羽田|大阪|関空|関西|伊丹|神戸|京都|名古屋|中部|セントレア|札幌|千歳|函館|旭川|仙台|新潟|富山|小松|静岡|茨城|岡山|広島|高松|松山|福岡|北九州|佐賀|長崎|熊本|大分|宮崎|鹿児島|那覇|沖縄|石垣|\b(NRT|HND|TYO|KIX|ITM|OSA|UKB|NGO|CTS|SPK|FUK|OKA|JAPAN|TOKYO|NARITA|HANEDA|OSAKA|KANSAI|NAGOYA|SAPPORO|FUKUOKA|OKINAWA)\b/i;
const norm=s=>String(s||'').replace(/[（(].*?[）)]/g,'').replace(/国際空港|空港|\s/g,'').toLowerCase();
const same=(a,b)=>{ if(JP_PORT.test(a)&&JP_PORT.test(b)) return true; const x=norm(a),y=norm(b); return !!x&&!!y&&(x.includes(y)||y.includes(x)); };
const legsOf=d=>(d.flights||[]).map(f=>{
  const seq=String((f&&f.route)||'').split(/[→↔]/).map(s=>s.trim()).filter(Boolean);
  return {a:(f&&f.from)||seq[0]||'',b:(f&&f.to)||seq[seq.length-1]||'',round:!!f&&(f.trip==='round'||/↔/.test(f.route||'')),price:Number(f&&f.price)||0};
}).filter(l=>l.a||l.b);
// 出発地に戻る航空券（移動）があるか
const backToStart=legs=>legs.length>0&&(legs.some(l=>(l.round&&same(l.a,legs[0].a))||same(l.b,legs[0].a))||(legs.some(l=>JP_PORT.test(l.a))&&legs.some(l=>JP_PORT.test(l.b))));
const target=d=>!!d&&d.type!=='transit'&&!isDomestic(d)&&(d.countries||[]).length>0&&costTotalOf(d)>0;
// 周遊の一部を1本にした記事：日本発ではなく、出発地にも戻らない旅
export const isPartOfTour=d=>target(d)&&!!d.notFromJapan&&!backToStart(legsOf(d));
// 行きと帰りの航空券がそろっていない旅
export const isStayOnly=d=>{
  if(!target(d)||isPartOfTour(d)) return false;
  const legs=legsOf(d);
  if(backToStart(legs)&&d.notFromJapan) return false;   // 留学先などからの往復（電車・バスも含む）
  if(!(Number((d.costs||{}).flight)>0)) return true;
  if(!legs.length||backToStart(legs)) return false;
  // 出発地に戻らない旅：訪れた国の数より航空券の数が多ければ、最後の国を出る航空券（帰り）もあるとみなす
  if(legs.length>new Set(d.countries).size) return false;
  // 日本発で、航空券代を合計でだけ書いている記事は、往復分とみなす
  if(JP_PORT.test(legs[0].a)&&!legs.some(l=>l.price>0)) return false;
  return true;
};
export const costHead=d=>'この旅の費用'+(isPartOfTour(d)?'（周遊の一部）':isStayOnly(d)?'（現地滞在費）':'');
