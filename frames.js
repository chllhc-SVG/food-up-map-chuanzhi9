'use strict';

// Sample a local browser video. Only the explicit crop is sent to our own loopback OCR endpoint.
function setupFrames(review) {
  const host = $('frame-panel');
  const pane = tag('details'),
    panel = tag('div', 'frame-grid');
  const left = tag('div'),
    right = tag('div');
  const supported =
    location.protocol === 'http:' && location.hostname === '127.0.0.1' && /Win/i.test(navigator.platform);
  const title = tag('summary', '', '从本地视频读取画面字幕' + (supported ? '' : ' · Windows 本机服务'));
  const video = tag('video'),
    clip = tag('input'),
    text = tag('textarea'),
    status = tag('p');
  const controls = tag('div', 'frame-controls'),
    importRow = tag('div', 'frame-controls');
  clip.type = 'file';
  clip.id = 'frame-file';
  clip.accept = 'video/*';
  clip.setAttribute('aria-label', '选择有权使用的本地视频');
  video.id = 'frame-preview';
  video.controls = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.hidden = true;
  text.id = 'frame-text';
  text.rows = 6;
  text.placeholder = '识别结果可以修改。时间为取样点，请在视频里核实。';
  text.setAttribute('aria-label', '校对画面字幕');
  status.id = 'frame-status';
  status.setAttribute('role', 'status');
  function select(label, id, opts) {
    const l = tag('label', '', label),
      s = tag('select');
    s.id = id;
    for (const [n, v] of opts) s.add(new Option(n, v));
    l.append(s);
    controls.append(l);
    return s;
  }
  const crop = select('识别范围', 'frame-region', [
    ['底部 36%', '0.36'],
    ['下半屏', '0.5'],
    ['整个画面', '1'],
  ]);
  const step = select('从当前时间开始', 'frame-step', [
    ['仅此帧', '0'],
    ['每 1 秒', '1'],
    ['每 2 秒', '2'],
    ['每 3 秒', '3'],
    ['每 5 秒', '5'],
  ]);
  let url = '',
    generation = 0,
    controller = null;
  const run = btn('识别画面', capture, 'frame-direct');
  run.id = 'frame-read';
  run.disabled = true;
  controls.append(run);
  function stamp(t) {
    return [Math.floor(t / 3600), Math.floor(t / 60) % 60, Math.floor(t) % 60]
      .map((n) => String(n).padStart(2, '0'))
      .join(':');
  }
  function clear() {
    ++generation;
    controller?.abort();
    video.pause();
    video.removeAttribute('src');
    video.load();
    video.hidden = true;
    if (url) URL.revokeObjectURL(url);
    url = '';
    clip.value = '';
    text.value = '';
    status.textContent = '';
    send.disabled = practice.disabled = false;
    run.disabled = true;
    pane.open = false;
  }
  const send = btn(
    '送入字幕分析',
    () => {
      if (!text.value.trim()) {
        status.textContent = '请先读取或粘贴带时间的字幕。';
        return;
      }
      // Never associate the teaching fixture with a real creator, even when a BV is already selected.
      const line = text.value.replace(/\s+/g, '');
      if (
        clip.files[0]?.name === '字幕识别练习.mp4' ||
        (line.includes('云角小馆') && line.includes('初夏甜铺'))
      ) {
        status.textContent = '这是虚构样片，请点「样片练习」。样片内容不能关联真实原片。';
        practice.focus();
        return;
      }
      if (!review.bvid() || !s.data?.catalog.some((v) => v.bvid === review.bvid())) {
        status.textContent = '请先在下方「原片」选择与视频一致的 BV 号。';
        $('ev-bvid').focus();
        return;
      }
      const batch = generation;
      const selected = review.bvid();
      const incoming = text.value;
      const previous = $('ev-text').value;
      const transfer = () => {
        if (
          batch !== generation ||
          selected !== review.bvid() ||
          incoming !== text.value ||
          previous !== $('ev-text').value
        ) {
          status.textContent = '视频、原片或文字已改变。请核对后重新送入。';
          return;
        }
        video.pause();
        review.importText(incoming, { source: 'ocr', analyze: true });
        scrollToId('evidence-root');
      };
      if ($('ev-text').value.trim() && $('ev-text').value !== text.value) {
        status.replaceChildren(
          tag('span', '', '替换下方未保存的草稿？ '),
          btn('确认替换', () => {
            status.textContent = '已送入分析。';
            transfer();
          }),
        );
      } else transfer();
    },
    'frame-direct',
  );
  send.id = 'frame-send';
  const practice = btn('样片练习', () => {
    if (!text.value.trim()) {
      status.textContent = '请先用随包练习样片读取带时间的文字。';
      return;
    }
    video.pause();
    review.practiceText(text.value);
    scrollToId('evidence-root');
  });
  practice.id = 'frame-practice';
  importRow.append(send, practice, btn('清除视频和取样', clear));
  left.append(clip, video, controls);
  right.append(
    tag(
      'p',
      '',
      '随包示例选「每 2 秒」识别，再点「样片练习」。使用自己的视频时，请先在下方核对同一版本的 BV 号。',
    ),
    text,
    importRow,
    status,
  );
  panel.append(left, right);
  pane.append(title);
  if (supported) {
    pane.append(
      tag(
        'p',
        '',
        '视频在浏览器中播放。点击识别后最多截取 10 帧，仅送至本机 Windows 简体中文识别组件。可处理画面中的文字，不会转写声音。',
      ),
      panel,
    );
  } else {
    pane.append(
      tag(
        'p',
        '',
        '本入口需在 Windows 中解压评审源码，双击「启动.cmd」，并已安装系统简体中文识别组件。此处可直接使用下方的字幕、AI 摘要或模拟合辑。',
      ),
    );
  }
  host.append(pane);
  clip.onchange = () => {
    const f = clip.files[0];
    if (!f) return;
    ++generation;
    controller?.abort();
    if (url) URL.revokeObjectURL(url);
    text.value = '';
    status.textContent = '读取本地视频…';
    send.disabled = practice.disabled = false;
    video.hidden = false;
    run.disabled = true;
    url = URL.createObjectURL(f);
    video.src = url;
  };
  video.onloadeddata = () => {
    status.textContent = '拖到要识别的起始位置，再选择识别范围。';
    run.disabled = false;
  };
  video.onerror = () => {
    if (url) {
      run.disabled = true;
      status.textContent = '浏览器无法解码该视频。可改用 MP4（H.264）或导入字幕。';
    }
  };
  function seek(t) {
    if (!video.seeking && video.readyState >= 2 && Math.abs(video.currentTime - t) < 0.005)
      return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(false), 6000);
      function finish(ok) {
        clearTimeout(timer);
        video.removeEventListener('seeked', ready);
        ok ? resolve() : reject(new Error('视频定位超时，请尝试别的时间点。'));
      }
      const ready = () => finish(true);
      video.addEventListener('seeked', ready);
      video.currentTime = t;
    });
  }
  async function capture() {
    if (!url || run.disabled || !Number.isFinite(video.duration)) return;
    const n = ++generation,
      t0 = Math.min(video.currentTime, Math.max(0, video.duration - 0.05)),
      delta = Number(step.value);
    video.pause();
    run.disabled = true;
    send.disabled = practice.disabled = true;
    const rgba = tag('canvas'),
      ctx = rgba.getContext('2d'),
      width = video.videoWidth,
      height = video.videoHeight;
    const band = Math.floor(height * Number(crop.value)),
      scale = Math.min(1440 / width, 1050 / band, 1.6);
    rgba.width = Math.round(width * scale);
    rgba.height = Math.round(band * scale);
    const frames = [],
      times = [];
    try {
      let used = 0;
      for (let i = 0; i < (delta ? 10 : 1); i++) {
        const t = t0 + i * delta;
        if (t >= video.duration || rgba.width * rgba.height * (i + 1) > 12000000) break;
        status.textContent = '正在取第 ' + (i + 1) + ' 帧…';
        // Move just inside the first frame group. A preloaded 0s poster can
        // still be blank until the decoder has finished its first seek.
        await seek(t === 0 ? Math.min(0.06, video.duration / 2) : t);
        if (n !== generation) return;
        ctx.drawImage(video, 0, height - band, width, band, 0, 0, rgba.width, rgba.height);
        const png = rgba.toDataURL('image/png').split(',')[1];
        used += png.length + 1;
        if (used > 12 * 1024 * 1024) break;
        frames.push(png);
        times.push(t);
      }
      if (!frames.length) throw new Error('无法截取画面，请更换片段或范围。');
      status.textContent = '本机正在识别 ' + frames.length + ' 帧…';
      video.currentTime = t0;
      controller = new AbortController();
      const r = await fetch('/frame-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: frames.join('\n'),
        signal: controller.signal,
      });
      const payload = await r.json();
      if (n !== generation) return;
      if (!r.ok) throw new Error(payload.message);
      const cues = [];
      payload.frames.forEach((str, i) => {
        if (str && payload.frames[i - 1] !== str) cues.push(stamp(times[i]) + ' ' + str);
      });
      text.value = cues.join('\n');
      status.textContent = cues.length
        ? '本次读取 ' + frames.length + ' 帧，保留 ' + cues.length + ' 条文字。校对店名与时间后再分析。'
        : '未找到文字，请换个时间点或改用全画面。';
    } catch (e) {
      if (n === generation) status.textContent = e.message || '画面识别不可用，请导入字幕。';
    } finally {
      if (n === generation) run.disabled = send.disabled = practice.disabled = false;
    }
  }
  return { reset: clear, pause: () => video.pause() };
}
