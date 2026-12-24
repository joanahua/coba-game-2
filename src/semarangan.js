// src/semarangan.js
// Bank dialog boso Semarangan + logika emosi NPC lan pemicu callout

export const DIALOG_POOL = {
  nyisi_alus: [
    'Nyelip alus, Bos.',
    'Sip, tak kasih celah sitik.',
    'Lewat kiwa-tengen wae, sing ati-ati.',
    'Apik kuwi, ora nyenggol.',
  ],
  nyisi_mepet: [
    'Weh, mepet tenan kuwi!',
    'Nyisi-nyisi, ning ojo nganti nyrempet spion!',
    'Wah, jantungku meh copot, Mas.',
  ],
  klakson_sopan: [
    'Siap, tak minggir.',
    'Oke, wis krungu klaksone.',
    'Monggo ndhisik, Mas.',
  ],
  klakson_arogan: [
    'Pencet terus wae, tak kira dalanmu dewe?',
    'Aja klakson-klakson, padha macete!',
  ],
  arogan_serempet: [
    'Weh! Matamu nggo apa, Mas?!',
    'Ojo ngawur ngono ta, cok! Kena iki!',
    'Kira dalan e mbahmu po piye?!',
    'Mandeg kene nek wani, ojo mlayu!',
  ],
  arogan_rem_mendadak: [
    'Heh! Ngerem dadakan ngono, meh ngajak tabrakan?!',
    'Lampu remmu endi, Bos?!',
  ],
  rival_nempel: [
    'Wis cedhak iki, ojo kendor!',
    'Awas kebalap ning tanjakan Tembalang!',
    'Kae ngarep macet, siap-siap nyisi!',
  ],
  santai_semarang: [
    'Piye kabare, adoh iki tekan Undip.',
    'Tanjakan Tembalang mulai kerasa, siapke gigi.',
    'Sore-sore ngene hawane penak, ning tetep macet.',
  ],
};

export const NPC_PERSONALITY = {
  angkot_nakal: { label: 'Angkot Kencana', angerGain: 1.45, blockChance: 0.7 },
  truk_semen:   { label: 'Truk Semen',     angerGain: 0.85, blockChance: 0.45 },
  motor_nyisi:  { label: 'Beat Street',    angerGain: 1.25, blockChance: 0.55 },
  mobil_kota:   { label: 'LCGC Plat H',    angerGain: 1.0,  blockChance: 0.6 },
};

function pickRandom(list, fallback = '') {
  if (!Array.isArray(list) || list.length === 0) return fallback;
  return list[Math.floor(Math.random() * list.length)];
}

/**
 * Hitung tingkat nesu (0..100) lan status aksi NPC.
 * @param {object} opts
 * @param {number} opts.currentAnger
 * @param {string} opts.eventType - 'near_miss_safe' | 'near_miss_close' | 'horn' | 'sideswipe' | 'brake_check'
 * @param {number} opts.hornCooldown - sisa detik cooldown klakson
 * @param {string} opts.personalityKey
 */
export function evaluateNpcReaction({
  currentAnger = 0,
  eventType,
  hornCooldown = 0,
  personalityKey = 'mobil_kota',
}) {
  const trait = NPC_PERSONALITY[personalityKey] || NPC_PERSONALITY.mobil_kota;
  let delta = 0;
  let category = 'santai_semarang';
  let behavior = 'keep_lane'; // 'keep_lane' | 'yield' | 'block_lane' | 'flash_highbeam' | 'tailgate'
  let scoreDelta = 0;

  switch (eventType) {
    case 'near_miss_safe':
      delta = -4;
      category = 'nyisi_alus';
      behavior = 'keep_lane';
      scoreDelta = 15;
      break;

    case 'near_miss_close':
      delta = 14 * trait.angerGain;
      category = 'nyisi_mepet';
      behavior = currentAnger + delta >= 55 ? 'flash_highbeam' : 'keep_lane';
      scoreDelta = 25;
      break;

    case 'horn':
      if (hornCooldown > 0.6) {
        delta = 18 * trait.angerGain;
        category = 'klakson_arogan';
        behavior = 'block_lane';
      } else {
        delta = -6;
        category = 'klakson_sopan';
        behavior = 'yield';
        scoreDelta = 5;
      }
      break;

    case 'brake_check':
      delta = 26 * trait.angerGain;
      category = 'arogan_rem_mendadak';
      behavior = 'tailgate';
      scoreDelta = -20;
      break;

    case 'sideswipe':
      delta = 42 * trait.angerGain;
      category = 'arogan_serempet';
      behavior = Math.random() < trait.blockChance ? 'block_lane' : 'flash_highbeam';
      scoreDelta = -50;
      break;

    default:
      delta = -2;
      category = 'santai_semarang';
      behavior = 'keep_lane';
      break;
  }

  const nextAnger = Math.max(0, Math.min(100, currentAnger + delta));
  const isAngry = nextAnger >= 65;

  return {
    anger: Number(nextAnger.toFixed(1)),
    isAngry,
    behavior,
    scoreDelta,
    speaker: trait.label,
    line: pickRandom(DIALOG_POOL[category], 'Weh, ati-ati!'),
    highBeamFlash: isAngry || behavior === 'flash_highbeam',
  };
}
