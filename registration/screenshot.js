// Payment screenshot field, used next to the UTR on the registration payment step and on the team page.
// The image is shrunk in the browser to a JPG of at most 600 KB, so it fits in Firestore (no Storage bucket needed).
import { paymentScreenshotMaxBytes } from './rules.js';

const kilobytes = (bytes) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

async function shrink(file) {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image: a screenshot from your payment app.');
  if (file.size > 25 * 1024 * 1024) throw new Error('This image is too large. Choose a screenshot under 25 MB.');
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error('This image could not be read. Take a PNG or JPG screenshot and try again.'); }
  try {
    for (const side of [1600, 1200, 900]) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.7, 0.55]) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob && blob.size <= paymentScreenshotMaxBytes) return blob;
      }
    }
  } finally {
    bitmap.close?.();
  }
  throw new Error('This screenshot could not be made small enough. Crop it to the payment details and try again.');
}

// The JPG as a data URL, for the JSON request.
export function screenshotData(shot) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('The screenshot could not be read. Choose it again.'));
    reader.readAsDataURL(shot.blob);
  });
}

function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

// shot: { blob, url, size } or null. change(shot) is called with the new screenshot; busy(promise) while it is prepared.
export function screenshotField({ shot, change, busy }) {
  const name = 'paymentScreenshot';
  const box = element('div', { class: 'field shot' });
  const title = element('span', { class: 'shot-title', id: `${name}-label` }, 'Payment screenshot');
  const input = element('input', {
    id: name, name, type: 'file', accept: 'image/*', class: 'shot-input', required: '',
    'aria-labelledby': `${name}-label ${name}-pick`, 'aria-describedby': `${name}-hint ${name}-error`,
  });
  const pick = element('label', { for: name, class: 'shot-pick', id: `${name}-pick` });
  const error = element('span', { class: 'field-error', id: `${name}-error`, hidden: '' });

  function draw(current, preparing = false) {
    if (preparing) { pick.replaceChildren(element('span', { class: 'shot-empty' }, 'Preparing screenshot…')); return; }
    if (!current) {
      pick.replaceChildren(element('span', { class: 'shot-plus', 'aria-hidden': 'true' }, '+'), element('span', { class: 'shot-empty' }, 'Choose screenshot'));
      return;
    }
    pick.replaceChildren(element('img', { class: 'shot-thumb', src: current.url, alt: '' }),
      element('span', { class: 'shot-name' }, `Added · ${kilobytes(current.size)}`),
      element('span', { class: 'shot-change', 'aria-hidden': 'true' }, 'Change'));
  }

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    input.removeAttribute('aria-invalid');
    error.hidden = true;
    draw(null, true);
    const task = shrink(file).then((blob) => {
      const next = { blob, url: URL.createObjectURL(blob), size: blob.size };
      if (shot?.url) URL.revokeObjectURL(shot.url);
      shot = next;
      draw(shot);
      change(shot);
    }, (problem) => {
      draw(shot);
      input.setAttribute('aria-invalid', 'true');
      error.textContent = problem.message;
      error.hidden = false;
    });
    busy?.(task);
  });

  draw(shot);
  box.append(title, input, pick, element('span', { class: 'hint', id: `${name}-hint` }, 'From your payment app, showing the amount and UTR.'), error);
  return box;
}
