export const HEROES = [
  {
    id: 0,
    slug: 'northern-scout',
    image: '/lobby-hero-0.webp',
    accent: '#b65446',
    name: {
      ru: 'Северная следопытка',
      kk: 'Солтүстік ізкесер',
      en: 'Northern Scout'
    },
    description: {
      ru: 'Знает каждую тропу в заснеженной тайге.',
      kk: 'Қарлы тайгадағы әрбір соқпақты біледі.',
      en: 'Knows every trail across the snowy taiga.'
    }
  },
  {
    id: 1,
    slug: 'forest-guide',
    image: '/lobby-hero-1.webp',
    accent: '#597455',
    name: {
      ru: 'Лесной проводник',
      kk: 'Орман жолсерігі',
      en: 'Forest Guide'
    },
    description: {
      ru: 'Надёжный спутник с тёплым шарфом и компасом.',
      kk: 'Жылы шарфы мен компасы бар сенімді серік.',
      en: 'Reliable guide with a warm scarf and compass.'
    }
  },
  {
    id: 2,
    slug: 'winter-traveler',
    image: '/lobby-hero-2.webp',
    accent: '#789cb8',
    name: {
      ru: 'Зимняя путешественница',
      kk: 'Қысқы саяхатшы',
      en: 'Winter Traveler'
    },
    description: {
      ru: 'Коллекционирует огни северных городов.',
      kk: 'Солтүстік қалалардың шамдарын жинайды.',
      en: 'Collects lantern light from northern towns.'
    }
  },
  {
    id: 3,
    slug: 'arctic-hunter',
    image: '/lobby-hero-3.webp',
    accent: '#df7130',
    name: {
      ru: 'Полярный охотник',
      kk: 'Поляр аңшысы',
      en: 'Arctic Hunter'
    },
    description: {
      ru: 'Заметная оранжевая парка и быстрый шаг по насту.',
      kk: 'Алыстан көрінетін қызғылт сары күрте мен ширақ адым.',
      en: 'Bright orange parka and swift stride on crusted snow.'
    }
  },
  {
    id: 4,
    slug: 'ice-fisherman',
    image: '/lobby-hero-4.webp',
    accent: '#dfb03b',
    name: {
      ru: 'Зимний рыбак',
      kk: 'Қысқы балықшы',
      en: 'Ice Fisherman'
    },
    description: {
      ru: 'Непромокаемый жёлтый плащ и термос горячего чая.',
      kk: 'Су өткізбейтін сары күрте және ыстық шай құйылған термос.',
      en: 'Yellow storm coat and a thermos of hot tea.'
    }
  },
  {
    id: 5,
    slug: 'glaciologist',
    image: '/lobby-hero-5.webp',
    accent: '#c5d3de',
    name: {
      ru: 'Учёный-гляциолог',
      kk: 'Гляциолог ғалым',
      en: 'Glaciologist'
    },
    description: {
      ru: 'Изучает снежные кристаллы и полярное сияние.',
      kk: 'Қар кристалдары мен солтүстік шұғыласын зерттейді.',
      en: 'Studies ice crystals and the winter aurora.'
    }
  },
  {
    id: 6,
    slug: 'holiday-courier',
    image: '/lobby-hero-6.webp',
    accent: '#91425f',
    name: {
      ru: 'Новогодний почтальон',
      kk: 'Жаңа жыл пошташысы',
      en: 'Holiday Courier'
    },
    description: {
      ru: 'Доставляет письма с пожеланиями точно в срок.',
      kk: 'Тілек хаттарды дәл уақытында жеткізеді.',
      en: 'Delivers wish letters right on schedule.'
    }
  },
  {
    id: 7,
    slug: 'forest-elder',
    image: '/lobby-hero-7.webp',
    accent: '#c59965',
    name: {
      ru: 'Старейшина леса',
      kk: 'Орман ақсақалы',
      en: 'Forest Elder'
    },
    description: {
      ru: 'Хранит старинные традиции праздника в дублёнке.',
      kk: 'Тон киген көне мереке дәстүрлерінің сақтаушысы.',
      en: 'Keeper of winter traditions in a warm sheepskin coat.'
    }
  }
];

export function resolveHeroIndex(value) {
  const index = Number(value);
  return Number.isInteger(index) && index >= 0 && index < HEROES.length ? index : 0;
}

export function heroName(index, lang = 'ru') {
  const hero = HEROES[resolveHeroIndex(index)];
  return hero.name[lang] || hero.name.ru;
}

export function heroDescription(index, lang = 'ru') {
  const hero = HEROES[resolveHeroIndex(index)];
  return hero.description[lang] || hero.description.ru;
}

/**
 * Computes procedural pose transforms for idle, 4-direction walk, jump, react, and hit.
 * Respects reducedMotion by returning a static neutral pose.
 */
export function computeHeroPose({
  state = 'idle',
  dir = 'down',
  time = 0,
  jumpVel = 0,
  jumpHeight = 0,
  hitTimer = 0,
  facing = 1,
  reducedMotion = false
} = {}) {
  const pose = {
    bobY: 0,
    tilt: 0,
    scaleX: facing < 0 ? -1 : 1,
    scaleY: 1,
    shadowScale: 1,
    alpha: 1,
    frame: 0,
    backTint: 0
  };
  if (reducedMotion) return pose;

  if (state === 'jump' || jumpHeight > 0.5) {
    const stretch = Math.max(-0.08, Math.min(0.11, jumpVel * 0.00055));
    pose.scaleY = 1 + stretch;
    pose.scaleX = (facing < 0 ? -1 : 1) * (1 - stretch * 0.55);
    pose.tilt = (facing < 0 ? -1 : 1) * 0.03;
    pose.shadowScale = Math.max(0.35, 1 - jumpHeight / 110);
    return pose;
  }

  if (state === 'react' || state === 'celebrate') {
    const wave = Math.abs(Math.sin(time * 9));
    pose.bobY = -wave * 10;
    pose.tilt = Math.sin(time * 12) * 0.07;
    pose.scaleY = 1 + wave * 0.05;
    pose.scaleX = (facing < 0 ? -1 : 1) * (1 - wave * 0.03);
    pose.shadowScale = 1 - wave * 0.25;
    return pose;
  }

  if (state === 'walk') {
    // 4-frame cycle: contact (0), down (1), passing (2), up (3)
    const cycle = (time * 9) % (Math.PI * 2);
    pose.frame = Math.floor(((time * 9) / (Math.PI * 2) * 4) % 4);
    const step = Math.sin(cycle);
    const bounce = Math.abs(Math.cos(cycle));
    const dirFactor = dir === 'up' ? 0.85 : dir === 'down' ? 1.08 : 1;
    pose.bobY = -bounce * 5.5 * dirFactor;
    pose.tilt = step * (dir === 'left' || dir === 'right' ? 0.065 : 0.04);
    pose.scaleY = 1 + (bounce - 0.5) * 0.06;
    pose.scaleX = (facing < 0 ? -1 : 1) * (1 - (bounce - 0.5) * 0.035);
    pose.shadowScale = 0.86 + (1 - bounce) * 0.14;
    if (dir === 'up') pose.backTint = 0.14;
  } else {
    // Idle breathing & subtle sway
    const breath = Math.sin(time * 2.5);
    const sway = Math.sin(time * 1.4);
    pose.bobY = -breath * 1.2;
    pose.scaleY = 1 + breath * 0.016;
    pose.scaleX = (facing < 0 ? -1 : 1) * (1 - breath * 0.008);
    pose.tilt = sway * 0.015;
  }

  if (hitTimer > 0) {
    pose.alpha = Math.floor(hitTimer * 18) % 2 === 0 ? 0.45 : 1;
    pose.tilt += Math.sin(hitTimer * 40) * 0.12;
  }
  return pose;
}

/**
 * Draws a hero sprite onto a 2D canvas with ground shadow, depth scaling, and animated pose.
 */
export function drawHeroOnCanvas(ctx, image, {
  x,
  y,
  height,
  jumpHeight = 0,
  pose,
  label = ''
}) {
  if (!image || !image.complete || !image.naturalWidth) return;
  const aspect = image.naturalWidth / image.naturalHeight;
  const drawH = height;
  const drawW = drawH * aspect;

  ctx.save();
  // Ground shadow
  ctx.fillStyle = `rgba(9, 20, 32, ${0.42 * (pose?.shadowScale ?? 1)})`;
  ctx.beginPath();
  ctx.ellipse(x, y, drawW * 0.36 * (pose?.shadowScale ?? 1), Math.max(3, drawH * 0.055 * (pose?.shadowScale ?? 1)), 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = pose?.alpha ?? 1;
  ctx.translate(x, y - jumpHeight + (pose?.bobY ?? 0));
  if (pose?.tilt) ctx.rotate(pose.tilt);
  ctx.scale(pose?.scaleX ?? 1, pose?.scaleY ?? 1);
  ctx.drawImage(image, -drawW / 2, -drawH, drawW, drawH);

  if (pose?.backTint) {
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = `rgba(10, 22, 36, ${pose.backTint})`;
    ctx.fillRect(-drawW / 2, -drawH, drawW, drawH);
    ctx.globalCompositeOperation = 'source-over';
  }
  ctx.restore();

  if (label) {
    ctx.save();
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const textW = ctx.measureText(label).width;
    const tagY = y - jumpHeight - drawH - 10;
    ctx.fillStyle = 'rgba(11, 22, 34, 0.72)';
    ctx.beginPath();
    ctx.roundRect(x - textW / 2 - 6, tagY - 11, textW + 12, 16, 8);
    ctx.fill();
    ctx.fillStyle = '#f8e6be';
    ctx.fillText(label, x, tagY + 1);
    ctx.restore();
  }
}
