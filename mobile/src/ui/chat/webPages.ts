const OWN_PAGE = /^about:/i;
const OUTSIDE_PAGE = /^https?:/i;

export interface VideoColors {
  readonly background: string;
  readonly text: string;
}

export interface VideoPage {
  readonly html: string;
  readonly baseUrl: string;
}

export function isOwnPage(url: string): boolean {
  return OWN_PAGE.test(url);
}

export function isOutsidePage(url: string): boolean {
  return OUTSIDE_PAGE.test(url);
}

export function videoPageOf(fileUri: string, { background, text }: VideoColors): VideoPage {
  const nameStart = fileUri.lastIndexOf("/") + 1;
  const name = encodeURIComponent(decodeURIComponent(fileUri.slice(nameStart)));
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
html,body{margin:0;height:100%;overflow:hidden;background:${background}}
video{display:block;width:100%;height:100%;object-fit:contain}
p{display:none;height:100%;margin:0;align-items:center;justify-content:center;color:${text};font:16px/22px sans-serif}
.failed video{display:none}
.failed p{display:flex}
</style>
</head>
<body>
<video src="${name}" controls autoplay playsinline controlslist="nofullscreen nodownload" disablepictureinpicture onerror="document.body.className='failed'"></video>
<p role="alert">This phone can't play this video</p>
</body>
</html>`;
  return { html, baseUrl: fileUri.slice(0, nameStart) };
}
