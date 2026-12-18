// A nyilvános belépő oldal (/auth/login): a régi CRM belépő oldalának felépítése és arculata. Önálló HTML,
// beágyazott képekkel és stílussal, ügyféladat nélkül; a „Belépés” gomb az Access-védett /auth/enter-re visz.
import { LOGO_DATA_URL, TEAM_PHOTO_DATA_URL } from "./images";

const GOOGLE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.73-.06-1.42-.19-2.09H12v3.96h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.93 3.27-4.77 3.27-7.95z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.8l-3.57-2.76c-.99.66-2.25 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.15v2.85A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.84 13.97A6.6 6.6 0 0 1 5.5 12c0-.68.12-1.34.34-1.97V7.18H2.15A11 11 0 0 0 1 12c0 1.78.43 3.46 1.15 4.82z"/><path fill="#EA4335" d="M12 5.5c1.62 0 3.07.56 4.21 1.65l3.16-3.16A10.6 10.6 0 0 0 12 1a11 11 0 0 0-9.85 6.18l3.69 2.85C6.71 7.43 9.14 5.5 12 5.5z"/></svg>`;

const STYLE = `
*{box-sizing:border-box}
html,body{margin:0;min-width:0}
body{background:#f6f3ee;color:#192630;font-family:"Inter",ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
main{min-height:100vh;min-height:100svh;display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr)}
.brand{background:#192630;color:#fff;position:relative;isolation:isolate;padding:clamp(20px,4svh,42px) clamp(24px,4vw,70px);display:grid;grid-template-rows:auto minmax(0,1fr) auto;gap:clamp(14px,2.5svh,26px);min-width:0;overflow:hidden}
.brand:after{content:"";position:absolute;z-index:-1;width:400px;height:400px;border:1px solid #b18a4d44;transform:rotate(35deg);right:-230px;bottom:-230px;box-shadow:0 0 0 65px #b18a4d0a,0 0 0 130px #b18a4d08;pointer-events:none}
.logo{width:max-content;max-width:100%;color:#caa76d;text-align:center}
.logo svg{display:block;width:clamp(56px,11svh,92px);max-width:100%;margin:0 auto 9px}
.logo-name{display:block;font-size:clamp(20px,3.2svh,28px);font-weight:800;letter-spacing:5px;padding-left:5px;white-space:nowrap}
.brand-content{min-height:0;min-width:0;display:grid;grid-template-rows:auto auto auto minmax(0,1fr);gap:clamp(9px,1.8svh,18px)}
.eyebrow{color:#caa76d;letter-spacing:2.4px;font-size:11px;font-weight:700;text-transform:uppercase;line-height:1.5;margin:0}
h1{font-size:clamp(26px,min(3.3vw,5.7svh),48px);font-weight:500;letter-spacing:-1.4px;line-height:1.12;margin:0}
.intro{color:#b8c2c8;line-height:1.6;font-size:clamp(12px,1.9svh,15px);margin:0}
.team-photo-frame{position:relative;min-width:0;min-height:0;overflow:hidden}
.team-photo{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:contain;object-position:left center;border-radius:10px}
.brand footer{font-size:10px;color:#83949f;letter-spacing:1px;line-height:1.5;margin:0}
.form{min-width:0;display:flex;justify-content:center;flex-direction:column;padding:clamp(24px,5svh,60px) clamp(28px,5vw,90px)}
.form-inner{width:100%;max-width:440px}
.line{width:45px;height:3px;background:#b18a4d;margin-bottom:clamp(16px,3.5svh,34px)}
h2{font-size:clamp(27px,3vw,34px);font-weight:500;letter-spacing:-1px;line-height:1.2;margin:12px 0 16px}
.description{color:#73808a;line-height:1.7;font-size:clamp(14px,1.4vw,16px);margin:0 0 clamp(20px,4svh,38px)}
.google{display:flex;align-items:center;justify-content:center;gap:12px;border:1px solid #dfd8cb;border-radius:9px;background:#fff;color:#192630;padding:clamp(15px,2.5svh,19px) 16px;font-size:15px;line-height:1.4;font-weight:700;width:100%;box-shadow:0 5px 15px #19263008;text-decoration:none;text-align:center;transition:border-color .15s ease,box-shadow .15s ease}
.google:hover{border-color:#b18a4d;box-shadow:0 8px 22px #19263014}
.google:focus-visible{outline:2px solid #b18a4d;outline-offset:4px}
.google svg{width:23px;height:23px;flex-shrink:0}
.help{color:#8b9296;font-size:12px;line-height:1.7;margin:18px 0 0}
.preview{margin:clamp(24px,6svh,56px) 0 0;font-size:10px;line-height:1.6;color:#9b9487;text-transform:uppercase;letter-spacing:1.2px}
@media(min-width:761px) and (min-height:481px){main{height:100vh;height:100svh}.brand,.form{min-height:0}}
@media(min-width:761px) and (max-height:600px){.brand{padding-top:18px;padding-bottom:18px;gap:12px}.logo svg{width:54px}.logo-name{font-size:18px}.brand-content{gap:9px}h1{font-size:27px}.intro{font-size:12px}.form{padding-top:20px;padding-bottom:20px}.line{margin-bottom:16px}h2{font-size:27px}.description{margin-bottom:20px}.preview{margin-top:24px}}
@media(min-width:761px) and (max-height:480px){.team-photo-frame{overflow:visible}.team-photo{position:static;height:auto}.brand-content{grid-template-rows:auto auto auto auto}}
@media(max-width:760px){main{grid-template-columns:minmax(0,1fr);height:auto}.brand{padding:max(28px,env(safe-area-inset-top)) 24px 28px;grid-template-rows:auto auto auto;gap:24px}.logo{justify-self:center}.logo svg{width:66px}.logo-name{font-size:20px}.brand-content{grid-template-rows:auto auto auto auto;gap:14px}.eyebrow{font-size:10px;letter-spacing:2px}h1{font-size:clamp(28px,6.2vw,42px);letter-spacing:-1px}.intro{font-size:13px}.team-photo-frame{margin-top:4px;overflow:visible}.team-photo{position:static;height:auto;width:100%}.brand footer{font-size:9px}.form{padding:32px 24px max(36px,env(safe-area-inset-bottom))}.line{margin-bottom:20px}h2{font-size:29px}.description{font-size:14px;margin-bottom:24px}.google{min-height:54px;padding:15px 12px;font-size:14px}.help{margin-top:16px}.preview{margin-top:28px}}
@media(max-width:360px){.brand,.form{padding-left:18px;padding-right:18px}h1{font-size:26px}.google{gap:9px;font-size:13px}}
`;

/** A gyökér belépés nélkül ezt adja. Üres 302 mobilon fehér lapot hagy, ezt a lap követi. */
export function loginRedirectHtml(): string {
  return `<!doctype html>
<html lang="hu">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0;url=/auth/login">
<title>City Life Ügyfélfolyamat</title>
<script>location.replace("/auth/login")</script>
</head>
<body style="margin:0;background:#f6f3ee;color:#192630;font-family:system-ui,sans-serif">
<p style="padding:24px"><a href="/auth/login">Tovább a belépéshez</a></p>
</body>
</html>`;
}

export function loginPage(): string {
  return `<!doctype html>
<html lang="hu">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#192630">
<title>City Life Ügyfélfolyamat – Belépés</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<section class="brand">
<div class="logo" aria-label="City Life Ingatlaniroda"><svg viewBox="250 160 790 765" role="img" aria-label="City Life épületlogó"><defs><filter id="gold" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 .792 0 0 0 0 .655 0 0 0 0 .427 -.638 -2.146 -.216 0 3"/></filter></defs><image href="${LOGO_DATA_URL}" width="1280" height="1280" filter="url(#gold)"/></svg><span class="logo-name">CITY LIFE</span></div>
<div class="brand-content">
<p class="eyebrow">City Life · Ügyfélfolyamat</p>
<h1>Az ingatlanok mögött<br>MI vagyunk.</h1>
<p class="intro">Ügyfelek, ingatlanok és a következő lépés.<br>A csapat közös munkája egy helyen.</p>
<div class="team-photo-frame"><img class="team-photo" src="${TEAM_PHOTO_DATA_URL}" alt="A City Life Ingatlaniroda csapata" width="1200" height="593"></div>
</div>
<footer>CITY LIFE INGATLANIRODA</footer>
</section>
<section class="form"><div class="form-inner">
<div class="line"></div>
<p class="eyebrow">City Life Ügyfélfolyamat</p>
<h2>Üdvözlünk újra!</h2>
<p class="description">Lépj be a Google-fiókoddal,<br>és folytasd ott, ahol abbahagytad.</p>
<a class="google" href="/auth/enter">${GOOGLE_ICON}Belépés Google-fiókkal</a>
<p class="help">A CRM-ben engedélyezett Gmail- vagy<br>city-life.hu-fiókodat használd.</p>
<p class="preview">City Life · Ügyfélfolyamat</p>
</div></section>
</main>
</body>
</html>`;
}
