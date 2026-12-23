// Camera control's switch (title card and the tablet's settings) and its small status in the corner.
// What it does is in cam-input.ts; this only shows it, in words, and turns it on and off.
import { cam, onCam, toggleCam } from './cam-input';

const SAY = {
  off: '',
  ask: 'Asking for the camera…',
  load: 'Getting ready…',
  seek: "Can't see your hand yet. Hold it up to the camera.",
  follow: 'Following your hand. Hold a fist for the menu.',
  lost: "Can't see your hand",
  error: '',
};
const say = () => (cam.status === 'error' ? cam.error : SAY[cam.status]);
const NOTE =
  "Hold your hand up to the webcam and the child's hand follows it, every finger too. Hold a fist for the menu. The picture stays on this device: it is never shown, saved or sent. The hand tracker is downloaded from Google and jsDelivr when you turn this on.";

/** "Your hand on camera: On / Off", what it's doing, and the note about the picture; in step with cam-input.ts. `cls` as mountPrefs. */
export function mountCam(host: HTMLElement, cls: string): void {
  const root = document.createElement('div');
  root.className = `${cls} rt-cam`;
  const row = document.createElement('div');
  row.className = `${cls}-row`;
  const h = document.createElement('span');
  h.textContent = 'Your hand on camera';
  const chips = document.createElement('div');
  chips.className = `${cls}-chips`;
  for (const on of [true, false]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = on ? 'On' : 'Off';
    b.dataset.cam = on ? 'on' : 'off';
    b.addEventListener('click', () => toggleCam(on));
    chips.appendChild(b);
  }
  const note = document.createElement('div');
  note.className = 'rt-camnote';
  note.style.flexBasis = '100%';
  const now = document.createElement('b');
  now.className = 'rt-camnow';
  now.setAttribute('role', 'status');
  note.append(now, NOTE);
  chips.appendChild(note);
  row.append(h, chips);
  root.appendChild(row);
  host.appendChild(root);
  draw(root);
}
function draw(root: ParentNode): void {
  root.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((b) => {
    const is = (b.dataset.cam === 'on') === cam.on;
    b.classList.toggle('on', is);
    b.setAttribute('aria-pressed', String(is));
  });
  root.querySelectorAll('.rt-camnow').forEach((e) => (e.textContent = say()));
}

/** The status in the corner while the camera is on: words while there's something to say, then just a dot. */
export function installCamChip(root: HTMLElement): void {
  const chip = document.createElement('div');
  chip.className = 'rtui-cam';
  chip.appendChild(document.createElement('i'));
  const text = document.createElement('span');
  text.setAttribute('role', 'status');
  chip.appendChild(text);
  root.appendChild(chip);
  let timer = 0;
  // ?camstats: how fast the camera and the tracker are here, in numbers.
  if (new URLSearchParams(location.search).has('camstats'))
    setInterval(() => {
      const s = (window as unknown as { __cam?: { stats: { fps: number; detect: number; age: number; where: string } } }).__cam?.stats;
      if (!s || !cam.on) return;
      chip.classList.remove('small');
      text.textContent = `${s.fps} pictures a second · ${Math.round(s.age)} ms old when read · ${Math.round(s.detect)} ms to find the hand (${s.where})`;
    }, 500);
  onCam(() => {
    draw(document);
    clearTimeout(timer);
    chip.dataset.s = cam.status;
    chip.classList.toggle('on', cam.status !== 'off');
    chip.classList.remove('small');
    text.textContent = say();
    if (cam.status === 'follow') timer = window.setTimeout(() => chip.classList.add('small'), 5000);
    if (cam.status === 'error') timer = window.setTimeout(() => chip.classList.remove('on'), 12000);
  });
}
