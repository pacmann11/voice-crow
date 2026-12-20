// The ten worlds of the flight (owner 19.12: «минимум 10 карт разных… продумай механику, как люди переходят от карты
// к карте — сколько нужно пролететь по времени»). One flight goes through them in order: each lasts a set time of
// flight (the first 15 s, then 20 s), the picture tears like the title poster and the next world is behind it. A crash
// starts the next flight at the beginning of the furthest world reached (or any opened one, picked on the title).
// The last world is Home: fly through it and the flight ends — the crow is home.
// Everything here is data: the course reads the world's rocks, gravity and how often it asks for silence; the scene
// reads its pictures and colours; the HUD reads the names.
import { speedAt, PX_PER_M } from './flight.js?v=202612201439';

// pal: back / front cloud bands (top → bottom colours, alpha), the mist (fill, wisp rgb), the warm or cool light laid
// over the crow, and the tint laid over the rocks' bodies (under their coral rim)
export const WORLDS = [
  { id: 'dawn', sec: 15, name: { ru: 'Рассвет', en: 'Dawn' }, to: { ru: 'до Рассвета', en: 'to Dawn' },
    joke: { ru: 'Разминка. Ворона в тебя верит.', en: 'Warm-up. The crow believes in you.' },
    pal: { back: ['#ffe6d6', '#f3c3c8', '#c9a6cf'], backA: 0.92, front: ['#fff4ea', '#fbd9d2', '#e6bfd6'], frontA: 0.97,
      mist: 'rgba(226,212,236,0.5)', wisp: [240, 230, 246], bird: 'rgba(255,170,130,0.10)', rock: 'rgba(54,30,104,0.24)' } },
  { id: 'sea', sec: 20, name: { ru: 'Море', en: 'The Sea' }, to: { ru: 'до Моря', en: 'to the Sea' },
    joke: { ru: 'Чайки обсуждают твой голос.', en: 'The gulls are discussing your voice.' },
    pal: { back: ['#ffffff', '#e6f3fa', '#b6d9ee'], backA: 0.8, front: ['#ffffff', '#ecf7fc', '#cbe4f1'], frontA: 0.95,
      mist: 'rgba(218,236,246,0.5)', wisp: [240, 248, 252], bird: 'rgba(255,240,220,0.06)', rock: 'rgba(30,60,110,0.18)' } },
  { id: 'canyon', sec: 20, name: { ru: 'Каньон', en: 'The Canyon' }, to: { ru: 'до Каньона', en: 'to the Canyon' },
    joke: { ru: 'Тут эхо. Оно тоже орёт.', en: 'There’s an echo. It yells too.' },
    pal: { back: ['#ffe8cc', '#f2c79a', '#c98f72'], backA: 0.85, front: ['#fff0dc', '#f6d2a8', '#d9a07e'], frontA: 0.95,
      mist: 'rgba(246,222,196,0.5)', wisp: [250, 232, 210], bird: 'rgba(255,170,100,0.10)', rock: 'rgba(90,40,60,0.18)' } },
  { id: 'city', sec: 20, name: { ru: 'Крыши', en: 'Rooftops' }, to: { ru: 'до Крыш', en: 'to the Rooftops' },
    joke: { ru: 'Соседи проснулись. Все.', en: 'The neighbours are awake. All of them.' },
    pal: { back: ['#c9d3f2', '#9aa7d6', '#5d6aa6'], backA: 0.7, front: ['#d8def5', '#aab4de', '#7480b8'], frontA: 0.9,
      mist: 'rgba(170,180,220,0.45)', wisp: [200, 208, 236], bird: 'rgba(120,140,220,0.10)', rock: 'rgba(20,24,70,0.22)' } },
  { id: 'jungle', sec: 20, name: { ru: 'Джунгли', en: 'The Jungle' }, to: { ru: 'до Джунглей', en: 'to the Jungle' },
    joke: { ru: 'Попугаи считают, что ты фальшивишь.', en: 'The parrots say you’re off-key.' },
    pal: { back: ['#f2fbe6', '#cfe8c2', '#8fc0a0'], backA: 0.85, front: ['#f6fff0', '#d6efcb', '#9fcbaa'], frontA: 0.95,
      mist: 'rgba(214,236,214,0.5)', wisp: [226, 244, 226], bird: 'rgba(220,255,200,0.06)', rock: 'rgba(20,60,40,0.18)' } },
  { id: 'fjord', sec: 20, name: { ru: 'Фьорд', en: 'The Fjord' }, to: { ru: 'до Фьорда', en: 'to the Fjord' },
    joke: { ru: 'Холодно. Ори теплее.', en: 'It’s cold. Yell warmer.' },
    pal: { back: ['#cfe8f2', '#8fbfd6', '#3f6f93'], backA: 0.75, front: ['#e2f2f8', '#a8d2e2', '#5a88a8'], frontA: 0.92,
      mist: 'rgba(170,210,230,0.45)', wisp: [200, 228, 240], bird: 'rgba(140,220,255,0.10)', rock: 'rgba(10,40,80,0.2)' } },
  { id: 'library', sec: 20, name: { ru: 'Библиотека', en: 'The Library' }, to: { ru: 'до Библиотеки', en: 'to the Library' },
    joke: { ru: 'Здесь надо тише. Сможешь?', en: 'Quiet, please. Can you?' }, hush: true,
    pal: { back: ['#fff0d6', '#f0d2a2', '#c99a6a'], backA: 0.6, front: ['#fff4e0', '#f4dab0', '#d6a878'], frontA: 0.9,
      mist: 'rgba(244,222,186,0.5)', wisp: [250, 236, 210], bird: 'rgba(255,200,130,0.10)', rock: 'rgba(70,30,20,0.18)' } },
  { id: 'volcano', sec: 20, name: { ru: 'Вулкан', en: 'The Volcano' }, to: { ru: 'до Вулкана', en: 'to the Volcano' },
    joke: { ru: 'Жарко. И громко.', en: 'Hot. And loud.' },
    pal: { back: ['#7a5070', '#4a3050', '#2a1a30'], backA: 0.7, front: ['#8a5a60', '#5a3446', '#2e1a26'], frontA: 0.9,
      mist: 'rgba(110,70,90,0.45)', wisp: [150, 110, 130], bird: 'rgba(255,120,60,0.12)', rock: 'rgba(40,10,10,0.15)' } },
  { id: 'space', sec: 20, name: { ru: 'Космос', en: 'Space' }, to: { ru: 'до Космоса', en: 'to Space' },
    joke: { ru: 'В космосе никто не услышит твой крик. Кроме вороны.', en: 'In space no one can hear you scream. Except the crow.' },
    grav: 0.8,                                     // the crow is lighter here: it sinks more slowly
    pal: { back: ['#b9a6e6', '#7d6bc0', '#3d2f7a'], backA: 0, front: ['#b9a6e6', '#7d6bc0', '#3d2f7a'], frontA: 0.6,
      mist: 'rgba(120,100,190,0.4)', wisp: [170, 150, 230], bird: 'rgba(170,150,255,0.10)', rock: 'rgba(20,10,60,0.18)' } },
  { id: 'home', sec: 20, name: { ru: 'Дом', en: 'Home' }, to: { ru: 'до Дома', en: 'to Home' },
    joke: { ru: 'Мама-ворона: «Чего так орёшь?»', en: 'Mum crow: “Why are you yelling?”' },
    pal: { back: ['#ffe4d8', '#f2c2c0', '#c9a0b8'], backA: 0.85, front: ['#fff0e6', '#f8d4cc', '#dcb4c4'], frontA: 0.95,
      mist: 'rgba(240,214,214,0.5)', wisp: [246, 228, 228], bird: 'rgba(255,180,140,0.10)', rock: 'rgba(60,30,60,0.18)' } },
];

// where each world starts, in px of the course (the speed grows with the distance, so equal times are not equal
// lengths); STARTS[WORLDS.length] = where Home ends
export const STARTS = (() => {
  const out = [0]; let x = 0;
  for (const w of WORLDS) { for (let t = 0; t < w.sec; t += 1 / 60) x += speedAt(x) / 60; out.push(Math.round(x)); }
  return out;
})();
export const worldAt = (x) => { let i = 0; while (i < WORLDS.length - 1 && x >= STARTS[i + 1]) i++; return i; };
export const END_M = Math.round(STARTS[WORLDS.length] / PX_PER_M);
