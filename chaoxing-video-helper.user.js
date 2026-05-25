// ==UserScript==
// @name         超星视频助手
// @namespace    https://chaoxing.com
// @version      6.0
// @description  超星/学习通视频任意倍速 + 拖拽进度条
// @author       Claude
// @match        *://*.chaoxing.com/*
// @match        *://chaoxing.com/*
// @grant        none
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';

  const speedOptions = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 16];
  let currentSpeedIdx = 2;
  let desiredSpeed = 2;
  let panel = null;

  // ========== 面板 ==========
  function createPanel() {
    if (document.getElementById('cx-panel')) return;
    const style = document.createElement('style');
    style.textContent =
      '#cx-panel{position:fixed;top:10px;right:10px;z-index:2147483647;background:#d32f2f;color:#fff;padding:10px 16px;border-radius:10px;font-size:14px;font-family:"Microsoft YaHei",sans-serif;box-shadow:0 4px 20px rgba(0,0,0,0.5);border:2px solid #ffeb3b}#cx-panel b{color:#ffeb3b;font-size:16px}#cx-panel small{color:#eee;font-size:11px;display:block;margin-top:3px}';
    document.head.appendChild(style);
    const p = document.createElement('div');
    p.id = 'cx-panel';
    p.innerHTML = '<b>⚡ 就绪</b><small>↑↓调速 1~16x  ←→跳5秒  |  进度条可拖</small>';
    document.body.appendChild(p);
    panel = p;
  }

  function updatePanel(v) {
    if (!panel || !v) return;
    const fmt = (t) => {
      t = t || 0;
      return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
    };
    const realSpeed = v.__speed || desiredSpeed;
    panel.querySelector('b').textContent =
      '⚡ ' + realSpeed.toFixed(1) + 'x  |  ' + fmt(v.currentTime) + ' / ' + fmt(v.duration);
  }

  // ========== 核心：劫持视频 ==========
  function hijackVideo(v) {
    if (!v || v.__hijacked) return;

    const nativePR = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate');
    const nativeCT = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');

    if (!nativePR || !nativePR.set) return;

    // 存储目标速度
    v.__speed = desiredSpeed;
    v.__seeking = false;

    // ---- playbackRate ----
    Object.defineProperty(v, 'playbackRate', {
      get() {
        return Math.min(nativePR.get.call(v), 2);
      },
      set(rate) {
        v.__speed = rate;
        nativePR.set.call(v, rate);
      },
      configurable: true,
    });

    // ---- currentTime ----
    Object.defineProperty(v, 'currentTime', {
      get() {
        return nativeCT.get.call(v);
      },
      set(t) {
        // 用户拖拽时允许任意跳转
        if (v.__seeking) {
          nativeCT.set.call(v, t);
          return;
        }
        // 非拖拽状态（平台尝试重置进度）：检测是否在回退
        const current = nativeCT.get.call(v);
        if (t < current - 1) {
          // 平台想回退进度，拦截
          return;
        }
        nativeCT.set.call(v, t);
      },
      configurable: true,
    });

    // ---- 阻止暂停 ----
    const origPause = v.pause.bind(v);
    v.pause = function () {
      if (v.__speed > 2 && !v.ended && !v.__userPause) {
        return Promise.resolve();
      }
      return origPause();
    };

    // ---- 拦截 seeking 事件（防止平台检测到拖拽） ----
    v.addEventListener('seeking', function (e) {
      v.__seeking = true;
      e.stopImmediatePropagation();
    }, true);

    v.addEventListener('seeked', function (e) {
      setTimeout(() => { v.__seeking = false; }, 100);
      e.stopImmediatePropagation();
    }, true);

    // ---- 拦截 ratechange 事件（防止平台检测到倍速变化） ----
    v.addEventListener('ratechange', function (e) {
      e.stopImmediatePropagation();
    }, true);

    // ---- 允许用户手动暂停（空格键） ----
    v.addEventListener('pause', function (e) {
      if (v.__userPause) {
        v.__userPause = false;
        return; // 允许真正的用户暂停
      }
      if (v.__speed > 2 && !v.ended) {
        e.stopImmediatePropagation();
      }
    }, true);

    v.__hijacked = true;
  }

  // ========== 查找视频 ==========
  function findVideos() {
    const results = [];
    const vids = document.querySelectorAll('video');
    for (const v of vids) results.push(v);

    const iframes = document.querySelectorAll('iframe');
    for (const f of iframes) {
      try {
        const doc = f.contentDocument || f.contentWindow.document;
        if (doc) {
          const fv = doc.querySelectorAll('video');
          for (const v of fv) results.push(v);
        }
      } catch (e) {}
    }
    return results;
  }

  // ========== 扫描 ==========
  function scan() {
    if (document.body && !panel) createPanel();

    const videos = findVideos();
    for (const v of videos) {
      hijackVideo(v);
    }

    const active = videos.find(v => v.duration > 0) || videos[0];
    if (active) {
      // 维持目标速度
      if (active.__speed && active.__speed > 0) {
        const nativePR = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate');
        const real = nativePR.get.call(active);
        if (Math.abs(real - active.__speed) > 0.1) {
          nativePR.set.call(active, active.__speed);
        }
      }
      updatePanel(active);
    }
  }

  // ========== 快捷键 ==========
  document.addEventListener('keydown', function (e) {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const videos = findVideos();
    if (videos.length === 0) return;

    const v = videos.find(vv => vv.duration > 0) || videos[0];
    if (!v) return;

    const nativePR = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate');
    const nativeCT = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');

    switch (e.key) {
      case 'ArrowUp':
        e.preventDefault();
        currentSpeedIdx = Math.min(speedOptions.length - 1, currentSpeedIdx + 1);
        desiredSpeed = speedOptions[currentSpeedIdx];
        nativePR.set.call(v, desiredSpeed);
        v.__speed = desiredSpeed;
        updatePanel(v);
        break;
      case 'ArrowDown':
        e.preventDefault();
        currentSpeedIdx = Math.max(0, currentSpeedIdx - 1);
        desiredSpeed = speedOptions[currentSpeedIdx];
        nativePR.set.call(v, desiredSpeed);
        v.__speed = desiredSpeed;
        updatePanel(v);
        break;
      case 'ArrowRight':
        e.preventDefault();
        v.__seeking = true;
        nativeCT.set.call(v, Math.min(v.duration, nativeCT.get.call(v) + 5));
        setTimeout(() => { v.__seeking = false; }, 100);
        updatePanel(v);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        v.__seeking = true;
        nativeCT.set.call(v, Math.max(0, nativeCT.get.call(v) - 5));
        setTimeout(() => { v.__seeking = false; }, 100);
        updatePanel(v);
        break;
      case ' ':
        // 空格：允许用户暂停
        e.preventDefault();
        v.__userPause = true;
        if (v.paused) {
          v.play();
        } else {
          const origPause = HTMLMediaElement.prototype.pause;
          origPause.call(v);
        }
        break;
    }
  });

  // ========== 启动 ==========
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(scan, 500);
    setTimeout(scan, 1500);
    setTimeout(scan, 3000);
  });
  setInterval(scan, 4000);
})();
