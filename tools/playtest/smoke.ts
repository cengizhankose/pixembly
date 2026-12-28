import { Tab } from './cdp';
const t = await Tab.open('data:text/html,<canvas id=c width=1440 height=900></canvas><script>const g=c.getContext("webgl2");const x=g.getExtension("WEBGL_debug_renderer_info");window.gpu=g.getParameter(x?x.UNMASKED_RENDERER_WEBGL:g.RENDERER);let i=0;(function f(){g.clearColor(0,(i++%60)/60,.4,1);g.clear(16384);requestAnimationFrame(f)})()</script>');
console.log(await t.eval('window.gpu'), await t.fps(3), 'hidden:', await t.eval('document.hidden'), t.problems);
await t.shot('/tmp/pix-smoke.png');
await t.close();
