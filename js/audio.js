/* VibeCut — аудиодвижок на Web Audio API: планирование клипов, громкость, фейды, скорость */
(function () {
  'use strict';
  const Vibe = (window.Vibe = window.Vibe || {});

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.nodes = [];
      this._token = 0;
    }

    ensureContext() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) throw new Error('Web Audio API недоступен в этом браузере');
        this.ctx = new AC({ latencyHint: 'interactive' });
      }
      return this.ctx;
    }

    stop() {
      this._token++;
      for (const n of this.nodes) {
        try { n.source.stop(); } catch (e) { /* уже остановлен */ }
        try { n.source.disconnect(); } catch (e) { /* noop */ }
        try { n.gain.disconnect(); } catch (e) { /* noop */ }
      }
      this.nodes = [];
      if (this.master) {
        try { this.master.disconnect(); } catch (e) { /* noop */ }
        this.master = null;
      }
    }

    /**
     * Запускает воспроизведение всех звучащих клипов с позиции startTime.
     * opts.destination — куда подключить мастер-гейн (по умолчанию колонки).
     * Возвращает момент старта в шкале AudioContext (или null, если контекст недоступен).
     */
    async play(project, startTime, opts) {
      opts = opts || {};
      this.stop();
      const token = ++this._token;
      startTime = Math.max(0, Number(startTime) || 0);

      let ctx;
      try { ctx = this.ensureContext(); } catch (e) { console.warn('[VibeCut] audio:', e.message); return null; }
      if (ctx.state === 'suspended') {
        try { await ctx.resume(); } catch (e) { /* браузер может запретить автозапуск */ }
      }
      if (token !== this._token) return null;

      // Собираем клипы со звуком и дожидаемся декодирования их буферов.
      const jobs = new Map();
      const entries = [];
      for (const track of project.tracks) {
        if (track.muted) continue;
        for (const clip of track.clips) {
          const asset = Vibe.model.getAsset(project, clip.assetId);
          if (!Vibe.model.clipHasAudio(clip, track, asset)) continue;
          const end = clip.start + clip.duration;
          if (end <= startTime + 0.0001) continue;
          const rt = Vibe.media.runtime[clip.assetId];
          if (!rt || !rt.url) continue;
          if (!rt.audioBuffer && !rt.decodeError) {
            jobs.set(clip.assetId, Vibe.media.ensureDecoded(clip.assetId));
          }
          entries.push(clip);
        }
      }
      if (jobs.size) {
        try { await Promise.all(Array.from(jobs.values())); } catch (e) { /* ошибки уже обработаны в ensureDecoded */ }
      }
      if (token !== this._token) return null;

      const master = ctx.createGain();
      master.gain.value = Math.max(0, (project.masterVolume == null ? 100 : project.masterVolume) / 100);
      master.connect(opts.destination || ctx.destination);
      this.master = master;

      const t0 = ctx.currentTime + 0.04;
      for (const clip of entries) {
        const rt = Vibe.media.runtime[clip.assetId];
        if (!rt || !rt.audioBuffer) continue;
        try { this._scheduleClip(ctx, master, clip, rt.audioBuffer, startTime, t0); }
        catch (e) { console.warn('[VibeCut] не удалось запланировать аудио клипа', clip.name, e); }
      }
      return t0;
    }

    _scheduleClip(ctx, master, clip, buffer, startTime, t0) {
      const sp = Math.max(0.01, Number(clip.speed) || 1);
      const clipStart = clip.start;
      const clipDur = clip.duration;
      const clipEnd = clipStart + clipDur;
      if (clipEnd <= startTime) return;

      const localStart = Math.max(0, startTime - clipStart);
      const srcOffset = Math.max(0, (Number(clip.in) || 0) + localStart * sp);
      if (srcOffset >= buffer.duration - 0.005) return;
      const remainingTimeline = clipDur - localStart;
      if (remainingTimeline <= 0.005) return;
      const availableTimeline = (buffer.duration - srcOffset) / sp;
      const playTimeline = Math.min(remainingTimeline, availableTimeline);
      if (playTimeline <= 0.005) return;

      const when = t0 + Math.max(0, clipStart - startTime);
      const baseVol = Math.max(0, (clip.volume == null ? 100 : clip.volume) / 100);
      if (baseVol <= 0.0001) return;

      let fi = Math.max(0, Math.min(Number(clip.fadeIn) || 0, clipDur));
      let fo = Math.max(0, Math.min(Number(clip.fadeOut) || 0, clipDur));
      if (fi + fo > clipDur) {
        const k = clipDur / (fi + fo);
        fi *= k; fo *= k;
      }

      const volAt = function (tl) {
        tl = Math.max(0, Math.min(clipDur, tl));
        if (fi > 0 && tl < fi) return baseVol * (tl / fi);
        if (fo > 0 && tl > clipDur - fo) return baseVol * ((clipDur - tl) / fo);
        return baseVol;
      };

      const points = [];
      points.push({ t: 0, g: fi > 0 ? 0 : baseVol });
      if (fi > 0) points.push({ t: fi, g: baseVol });
      if (fo > 0) {
        points.push({ t: Math.max(fi, clipDur - fo), g: baseVol });
        points.push({ t: clipDur, g: 0 });
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = sp;
      const gain = ctx.createGain();
      const initial = volAt(localStart);
      gain.gain.setValueAtTime(Math.max(0.0000, initial), when);
      for (const p of points) {
        if (p.t > localStart + 0.0002) {
          gain.gain.linearRampToValueAtTime(Math.max(0, p.g), when + (p.t - localStart));
        }
      }
      source.connect(gain);
      gain.connect(master);
      source.start(when, srcOffset, playTimeline * sp);
      this.nodes.push({ source: source, gain: gain });
    }
  }

  Vibe.AudioEngine = AudioEngine;
})();
