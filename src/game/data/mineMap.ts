import {
  AirPointDef,
  BakedTrackEdge,
  LampDef,
  Point,
  SwitchDef,
  TrackEdgeDef,
  TrackNode,
  ZoneDef,
} from '../types';

/**
 * Wymiary logicznego świata gry (pixel art map).
 * Powiększone i wydłużone od strony Wydawki (W) z miejscem na dalsze dorysowywanie torowiska.
 * Geometria poprawiona pod uwagi użytkownika i szkic: public/assets/aistudio/download_44490ac8.jpg
 */
export const MAP_BUILD_MODE = false;
export const WORLD_W = 1096;
export const WORLD_H = 1100;

/** Poprzeczna droga / pas z linią przerywaną pod trójkątem przy 11 (obniżona pod K/Kołyską) */
export const CROSSING_ROAD = {
  x: 348,
  y: 298,
  w: 176,
  h: 48,
};

/** Dwa szlabany przy przejeździe drogowym (wydłużony odcinek poniżej T2 i powyżej F1) + sygnalizator drogowy */
export const CROSSING_BARRIERS = {
  x1: 414,
  x2: 446,
  topY: 286, // wydłużony zjazd od T2 (186), nad obniżoną drogą (298)
  bottomY: 360, // kawałek w górę od F1 (388), pod obniżoną drogą (346)
  signalX: 458, // sygnalizator drogowy (zielone/czerwone dla aut)
  signalY: 322,
};

/** Brama przed szybem S (przerywana linia między rozjazdami 1 i 2) */
export const SHAFT_GATE = {
  x1: 780,
  x2: 828,
  y: 294,
  openWindowSec: 45, // Szybowy daje zielone światło na bramę od 00:45 (można też kliknąć ręcznie!)
};

/** Dwie bramy/drzwi wjazdowe do Komory Paliw (KP) — osobno na Tor 1 i Tor 2 (otwierane przez konwojenta) */
export const KP_GATES = {
  kp1: {
    id: 'kp_gate_1' as const,
    edgeId: 'e_kp_1_bay',
    x1: 912,
    x2: 940,
    y: 792,
    label: 'Brama KP Tor 1',
  },
  kp2: {
    id: 'kp_gate_2' as const,
    edgeId: 'e_kp_2_bay',
    x1: 950,
    x2: 978,
    y: 792,
    label: 'Brama KP Tor 2',
  },
};

/** Brama przed Rząpiem (R) za rozjazdem 7 */
export const RZAPIE_GATE = {
  x: 698,
  y: 129,
};

/** Rozjazdy w strefie zapylenia (szyb S → Wydawka W, w górę do R4–R5 oraz dalsza część torowiska M / F / P) */
export const DUSTY_SWITCH_IDS: string[] = [
  'sw_5',
  'sw_s_4',
  'sw_s_3',
  'sw_s_2',
  'sw_s_1',
  'sw_w_branch',
  'sw_s_bypass_bot',
  'sw_w_cross',
  'sw_w_merge',
  'sw_w_to_kmw',
  'sw_p_return',
  'sw_kp_lead',
  'sw_kmw_merge',
  'sw_6',
  'sw_7',
  'sw_9',
  'sw_10',
  'sw_11',
  'sw_12',
  'sw_13',
  'sw_14',
  'sw_15',
  'sw_f_branch',
  'sw_f_siding',
  'sw_p_branch',
];

/** Punkty sprężonego powietrza co dłuższy odstęp na całym torowisku (konwojent przedmuchuje rozjazdy) */
export const AIR_POINTS: AirPointDef[] = [
  {
    id: 'air_s_top',
    x: 774,
    y: 150,
    label: 'Powietrze R3–R5',
    switchIds: ['sw_5', 'sw_s_4', 'sw_s_3'],
  },
  {
    id: 'air_s_mid',
    x: 842,
    y: 288,
    label: 'Powietrze Szyb S',
    switchIds: ['sw_s_2', 'sw_s_1'],
  },
  {
    id: 'air_s_bot',
    x: 842,
    y: 618,
    label: 'Powietrze S → W',
    switchIds: ['sw_w_branch', 'sw_s_bypass_bot', 'sw_w_cross'],
  },
  {
    id: 'air_w_mid',
    x: 842,
    y: 806,
    label: 'Powietrze Wydawka W',
    switchIds: ['sw_w_merge', 'sw_kp_lead', 'sw_kmw_merge', 'sw_w_to_kmw', 'sw_p_return'],
  },
  {
    id: 'air_m_east',
    x: 590,
    y: 132,
    label: 'Powietrze Skład M (R6–R11)',
    switchIds: ['sw_6', 'sw_7', 'sw_9', 'sw_10', 'sw_11'],
  },
  {
    id: 'air_m_west',
    x: 300,
    y: 132,
    label: 'Powietrze Krzyżownica (R12–R15)',
    switchIds: ['sw_12', 'sw_13', 'sw_14', 'sw_15'],
  },
  {
    id: 'air_fp_mid',
    x: 462,
    y: 548,
    label: 'Powietrze Rampa F / P',
    switchIds: ['sw_f_branch', 'sw_f_siding', 'sw_p_branch'],
  },
];

export const TRACK_NODES: TrackNode[] = [
  // === NOWY ODCINEK ZA 11/10: KRZYŻOWNICA (12–15), WYWROT (WR) I KOŁYSKA (K) (wg download_3779a8d1.jpg CCW) ===
  // Górny tor (10 → 14 → 15 → odbojnica)
  { id: 'm_top_w', x: 32, y: 72, isBuffer: true },
  { id: 'j_15_k', x: 228, y: 72, switchId: 'sw_15k' },
  { id: 'j_15', x: 254, y: 72, switchId: 'sw_15' },
  { id: 'j_14', x: 344, y: 72, switchId: 'sw_14' },

  // Dolny tor (T1/11 → 12 → 13 → WR Wywrot → odbojnica)
  { id: 'm_low_w', x: 32, y: 108, isBuffer: true },
  { id: 'j_13', x: 254, y: 108, switchId: 'sw_13' },
  { id: 'j_12', x: 344, y: 108, switchId: 'sw_12' },

  // Odnoga od rozjazdu 15 przez przejazdowy krzyż (bez rozjazdu) prosto w dół do Kołyski (K) → odbojnica
  { id: 'k_mid', x: 188, y: 156 },
  { id: 'buf_k', x: 188, y: 258, isBuffer: true },

  // === ODCINEK 4 → 11 (wg zbliżenia download_0c943b93.jpg, przesunięty o +320px w prawo) ===
  // Górny tor równoległy (5 → 6 → 10 → 14)
  { id: 'j_10', x: 504, y: 72, zone: 'M', switchId: 'sw_10' },
  { id: 'j_6', x: 678, y: 72, zone: 'M', switchId: 'sw_6' },
  { id: 'j_8', x: 652, y: 34, isBuffer: true, zone: 'M' }, // odnoga 8 (rozgałęzienie z 6)

  // Główny dolny tor równoległy (4 → 5 → 7 → 9 → 11 → T1 → 12)
  { id: 'm_wye_l', x: 386, y: 108, zone: 'M', switchId: 'sw_wye_l' },
  { id: 'j_11', x: 474, y: 108, zone: 'M', switchId: 'sw_11' },
  { id: 'j_9', x: 538, y: 108, zone: 'M', switchId: 'sw_9' },
  { id: 'j_7', x: 678, y: 108, zone: 'M', switchId: 'sw_7' },
  { id: 'r_bay', x: 724, y: 248, isBuffer: true, zone: 'R' }, // Powiększone i obniżone Rząpie (R) — mieści całe 4 wozy!
  { id: 'j_5', x: 732, y: 108, zone: 'M', switchId: 'sw_5' },

  // Szczyt rozszerzonego trójkąta pod 11 → prosty zjazd przez drogę w dół ku F i P
  { id: 'j_l_top', x: 430, y: 186, switchId: 'sw_m_left' },

  // === GÓRA PRAWA: Odbojnica od strony szybu S ===
  { id: 'buf_s_top', x: 814, y: 46, isBuffer: true },

  // === LEWY CIĄG (wg download_8e5d3d7c.jpg): obniżony przejazd pod K, łagodny F1, dłuższy F1–F2, rampa F ===
  { id: 'j_l_cross_bot', x: 430, y: 372 },
  { id: 'j_l_split_f', x: 430, y: 388, switchId: 'sw_f_branch' },
  { id: 'f_top', x: 430, y: 514, zone: 'F', switchId: 'sw_f_siding' },
  { id: 'f_mid', x: 430, y: 606, zone: 'F' },
  { id: 'buf_f', x: 430, y: 694, isBuffer: true, zone: 'F' },

  // Równoległy prawy tor główny (wydłużony odcinek obok F → R2 do P → łuk do W)
  { id: 'l_main_top', x: 486, y: 484 },
  { id: 'l_main_j', x: 486, y: 606, switchId: 'sw_f_cross' },
  { id: 'l_main_mid', x: 486, y: 668 },
  { id: 'j_p_top', x: 486, y: 716, switchId: 'sw_p_branch' },
  { id: 'p_bay', x: 642, y: 752, isBuffer: true, zone: 'P' },

  // === SZYB S — dokładnie wg zbliżenia z rysunku użytkownika (rozjazdy 1, 2, 3, 4) ===
  { id: 'j_s_4', x: 792, y: 162, switchId: 'sw_s_4' },
  { id: 's_left_mid', x: 792, y: 266 },
  { id: 'j_s_3', x: 814, y: 206, switchId: 'sw_s_3' },
  { id: 'j_s_2', x: 814, y: 266, switchId: 'sw_s_2' },
  { id: 'j_s_1', x: 814, y: 326, switchId: 'sw_s_1' },
  { id: 's_center', x: 814, y: 394, zone: 'S' },
  { id: 'j_s_bot', x: 814, y: 578, switchId: 'sw_w_branch' }, // wydłużony tor od S do R8 (~6 materiałów)
  { id: 'j_s_bypass_bot', x: 814, y: 646, switchId: 'sw_s_bypass_bot' },

  // === WYDŁUŻONY DÓŁ: W (Wydawka / tymczasowy Wywrot) i dół szybu ===
  { id: 'w_top', x: 780, y: 682, zone: 'W' },
  { id: 'j_sw_cross', x: 814, y: 710, switchId: 'sw_w_cross' },
  { id: 'j_w_mid', x: 780, y: 770, switchId: 'sw_w_merge', zone: 'W' },
  { id: 'w_box', x: 780, y: 816, zone: 'W' },
  { id: 'j_w_xover', x: 780, y: 906, switchId: 'sw_w_to_kmw' }, // R22 nad R18 (odwrócony łącznik /)
  { id: 'j_p_w', x: 780, y: 950, switchId: 'sw_p_return' }, // R18 obniżony
  { id: 'buf_w_bot', x: 780, y: 1044, isBuffer: true }, // odbojnica — Czysta Woda

  // === DÓŁ PRAWY: Rozjazd na KP (Komora Paliw - 2 tory), Z (Zajezdnia) i wjazd do KMW ===
  { id: 'j_kp_split', x: 816, y: 780, switchId: 'sw_kp_lead' },
  { id: 'j_kmw_merge', x: 816, y: 846, switchId: 'sw_kmw_merge' }, // R23 wyżej (odwrócony łącznik /)
  { id: 'buf_s_bot', x: 816, y: 1066, zone: 'KMW' }, // wjazd do KMW (Komora Materiałów Wybuchowych)

  { id: 'j_kp_entry', x: 894, y: 848, switchId: 'sw_kp_inner' },
  { id: 'kp_1_bot', x: 926, y: 806, zone: 'KP' },
  { id: 'kp_1_top', x: 926, y: 666, isBuffer: true, zone: 'KP' },

  { id: 'j_z_kp2', x: 958, y: 852, switchId: 'sw_kp_outer' },
  { id: 'kp_2_bot', x: 964, y: 806, zone: 'KP' },
  { id: 'kp_2_top', x: 964, y: 666, isBuffer: true, zone: 'KP' },

  { id: 'z_stop', x: 1010, y: 852, zone: 'Z' },
  { id: 'buf_z', x: 1062, y: 852, isBuffer: true, zone: 'Z' },
];

export const TRACK_EDGE_DEFS: TrackEdgeDef[] = [
  // === Odcinek 4 → 5 → 6/7/R → 9/10 → 11 (wg zbliżenia download_0c943b93.jpg) ===
  // Łuk od rozjazdu 4 do rozjazdu 5
  {
    id: 'e_m_to_s_j',
    from: 'j_5',
    to: 'j_s_4',
    cp: { x: 790, y: 108 },
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'M',
    label: 'Łuk 5 ↔ 4',
  },
  // Dolny główny tor: 5 → 7 → 9 → 11 → T1 → 12
  {
    id: 'e_5_to_7',
    from: 'j_5',
    to: 'j_7',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'M',
  },
  {
    id: 'e_7_to_9',
    from: 'j_7',
    to: 'j_9',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'M',
  },
  {
    id: 'e_9_to_11',
    from: 'j_9',
    to: 'j_11',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'M',
  },
  {
    id: 'e_11_to_wye',
    from: 'j_11',
    to: 'm_wye_l',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'M',
  },
  {
    id: 'e_m_low_1',
    from: 'j_12',
    to: 'm_wye_l',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'M',
    label: 'Tor T1 ↔ 12',
  },
  // Górny tor równoległy: 5 → 6 → 10 → 14
  {
    id: 'e_5_to_6',
    from: 'j_5',
    to: 'j_6',
    cp: { x: 708, y: 74 },
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'M',
  },
  {
    id: 'e_6_to_8',
    from: 'j_6',
    to: 'j_8',
    cp: { x: 664, y: 54 },
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'M',
    label: 'Odnoga 6 → 8',
  },
  {
    id: 'e_6_to_10',
    from: 'j_6',
    to: 'j_10',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'M',
  },
  {
    id: 'e_m_top_1',
    from: 'j_14',
    to: 'j_10',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'M',
    label: 'Tor górny 10 ↔ 14',
  },
  // === KRZYŻOWNICA (12, 13, 14, 15) → WYWROT (WR) I KOŁYSKA (K) ===
  {
    id: 'e_12_to_13',
    from: 'j_12',
    to: 'j_13',
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Tor krzyżownicy 12–13',
  },
  {
    id: 'e_14_to_15',
    from: 'j_14',
    to: 'j_15',
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Tor krzyżownicy 14–15',
  },
  {
    id: 'e_12_to_15',
    from: 'j_12',
    to: 'j_15',
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Przekątna krzyżownicy 12–15',
  },
  {
    id: 'e_13_to_14',
    from: 'j_13',
    to: 'j_14',
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Przekątna krzyżownicy 13–14',
  },
  {
    id: 'e_15_mid',
    from: 'j_15',
    to: 'j_15_k',
    defaultCondition: 'good',
    repairCost: 0,
  },
  {
    id: 'e_15_to_buf',
    from: 'j_15_k',
    to: 'm_top_w',
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Odbojnica górna za 15',
  },
  {
    id: 'e_13_to_wr',
    from: 'j_13',
    to: 'm_low_w',
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Wywrot podłużny (WR) do odbojnicy',
  },
  {
    id: 'e_15_to_k',
    from: 'j_15_k',
    to: 'k_mid',
    cp: { x: 204, y: 88 },
    cp2: { x: 188, y: 118 },
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Zjazd z 15 prosto w dół na Kołyskę (K) — krzyż przejazdowy',
  },
  {
    id: 'e_k_tail',
    from: 'k_mid',
    to: 'buf_k',
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Kołyska (K) — żwir, piach i materiały (suwnica)',
  },
  // Łącznik ukośny 9 ↔ 10
  {
    id: 'e_9_to_10',
    from: 'j_9',
    to: 'j_10',
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Łącznik 9–10',
  },
  // Odgałęzienie od rozjazdu 7 przez bramę do powiększonego i obniżonego Rząpia (R)
  {
    id: 'e_7_to_r',
    from: 'j_7',
    to: 'r_bay',
    cp: { x: 718, y: 138 },
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'R',
    label: 'Dojazd do Rząpia (R) — wydłużony tor na 4 wozy',
  },
  // Rozszerzony trójkąt pod rozjazdem 11 (w stronę przejazdu drogowego i F/P)
  {
    id: 'e_m_wye_l',
    from: 'm_wye_l',
    to: 'j_l_top',
    cp: { x: 416, y: 142 },
    defaultCondition: 'worn',
    repairCost: 110,
  },
  {
    id: 'e_m_wye_r',
    from: 'j_11',
    to: 'j_l_top',
    cp: { x: 444, y: 142 },
    defaultCondition: 'damaged',
    repairCost: 160,
    label: 'Zjazd trójkąt 11 → F/P',
  },

  // === Wydłużony przejazd przez drogę ===
  {
    id: 'e_cross_l',
    from: 'j_l_top',
    to: 'j_l_cross_bot',
    defaultCondition: 'damaged',
    repairCost: 180,
    isCrossing: true,
    label: 'Przejazd drogowy (wyrwa)',
  },
  {
    id: 'e_l_drop',
    from: 'j_l_cross_bot',
    to: 'j_l_split_f',
    defaultCondition: 'good',
    repairCost: 0,
  },

  // === Prosty lewy tor F (Firma — rampa, rozładunek ręczny kontenerów) + łagodna łącznica F2–F3 ===
  {
    id: 'e_f_lead',
    from: 'j_l_split_f',
    to: 'f_top',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'F',
    label: 'Odcinek F1–F2 (postój jednostek)',
  },
  {
    id: 'e_f_mid',
    from: 'f_top',
    to: 'f_mid',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'F',
    label: 'Rampa Firma F (kontenery)',
  },
  {
    id: 'e_f_bot',
    from: 'f_mid',
    to: 'buf_f',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'F',
  },
  // Drugi łagodny łącznik w trapezie obok F (równoległy do łagodnego zjazdu F1)
  {
    id: 'e_f_cross_diag',
    from: 'f_top',
    to: 'l_main_j',
    cp: { x: 434, y: 552 },
    cp2: { x: 482, y: 568 },
    defaultCondition: 'good',
    repairCost: 0,
  },

  // === Równoległy prawy tor główny obok F → R2 (PBK P) → łuk do W ===
  {
    id: 'e_l_inner_1',
    from: 'j_l_split_f',
    to: 'l_main_top',
    cp: { x: 432, y: 424 },
    cp2: { x: 484, y: 448 },
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Łagodny zjazd z F1 na tor główny',
  },
  {
    id: 'e_l_inner_2',
    from: 'l_main_top',
    to: 'l_main_j',
    defaultCondition: 'good',
    repairCost: 0,
  },
  {
    id: 'e_l_inner_3',
    from: 'l_main_j',
    to: 'l_main_mid',
    defaultCondition: 'worn',
    repairCost: 130,
    label: 'Ciąg lewy (F → P)',
  },
  {
    id: 'e_l_inner_4',
    from: 'l_main_mid',
    to: 'j_p_top',
    defaultCondition: 'good',
    repairCost: 0,
  },
  {
    id: 'e_p_spur',
    from: 'j_p_top',
    to: 'p_bay',
    cp: { x: 524, y: 752 },
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'P',
    label: 'Bocznica PBK (P)',
  },
  {
    id: 'e_p_loop',
    from: 'j_p_top',
    to: 'j_p_w',
    cp: { x: 492, y: 878 },
    cp2: { x: 668, y: 978 },
    defaultCondition: 'damaged',
    repairCost: 210,
    label: 'Łuk P → W (rozwalony)',
  },

  // === Szyb S — wiernie według zbliżenia użytkownika (rozjazdy 1, 2, 3, 4) ===
  // Prosta odbojnica w górę od rozjazdu 3 (strona szybu)
  {
    id: 'e_s_top_stub',
    from: 'j_s_3',
    to: 'buf_s_top',
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Odbojnica (puste jednostki → S)',
  },
  // Łącznik ukośny 4 ↔ 3 (między torem równoległym a głównym)
  {
    id: 'e_s_diag_4_3',
    from: 'j_s_4',
    to: 'j_s_3',
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Łącznik rozjazdów 4–3',
  },
  // Górny tor równoległy po lewej (4 → w dół przez kreskowaną tamę → 1)
  {
    id: 'e_s_left_1',
    from: 'j_s_4',
    to: 's_left_mid',
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Tor równoległy przy S',
  },
  {
    id: 'e_s_mijanka_2',
    from: 's_left_mid',
    to: 'j_s_1',
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Wjazd pustych na rozjazd 1',
  },
  // Główny tor prosty: 3 → 2 → 1 → S
  {
    id: 'e_s_3_to_2',
    from: 'j_s_3',
    to: 'j_s_2',
    defaultCondition: 'good',
    repairCost: 0,
  },
  {
    id: 'e_s_2_to_1',
    from: 'j_s_2',
    to: 'j_s_1',
    defaultCondition: 'good',
    repairCost: 0,
  },
  // Duży łuk obejścia po prawej wokół szybu S i za budką sygnalisty (od rozjazdu 2 dołem za szyb)
  {
    id: 'e_s_bypass',
    from: 'j_s_2',
    to: 'j_s_bypass_bot',
    cp: { x: 1068, y: 386 },
    cp2: { x: 1022, y: 578 },
    defaultCondition: 'worn',
    repairCost: 150,
    label: 'Łuk obejścia wokół szybu S',
  },
  {
    id: 'e_s_shaft_in',
    from: 'j_s_1',
    to: 's_center',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'S',
    label: 'Tor szybowy S',
  },
  {
    id: 'e_s_shaft_out',
    from: 's_center',
    to: 'j_s_bot',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'S',
  },
  {
    id: 'e_s_after_bypass',
    from: 'j_s_bot',
    to: 'j_s_bypass_bot',
    defaultCondition: 'good',
    repairCost: 0,
  },

  // === Wydłużony dół szybu & W (Wydawka / tymczasowy Wywrot) ===
  {
    id: 'e_s_to_cross',
    from: 'j_s_bypass_bot',
    to: 'j_sw_cross',
    defaultCondition: 'good',
    repairCost: 0,
  },
  {
    id: 'e_sw_to_kp',
    from: 'j_sw_cross',
    to: 'j_kp_split',
    defaultCondition: 'good',
    repairCost: 0,
  },
  {
    id: 'e_kp_to_kmw_mid',
    from: 'j_kp_split',
    to: 'j_kmw_merge',
    defaultCondition: 'good',
    repairCost: 0,
  },
  {
    id: 'e_s_bot_stub',
    from: 'j_kmw_merge',
    to: 'buf_s_bot',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'KMW',
    label: 'Wjazd do KMW (Komora Materiałów Wybuchowych)',
  },
  {
    id: 'e_w_lead',
    from: 'j_s_bot',
    to: 'w_top',
    cp: { x: 788, y: 652 },
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'W',
  },
  {
    id: 'e_w_upper',
    from: 'w_top',
    to: 'j_w_mid',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'W',
  },
  {
    id: 'e_sw_cross_diag',
    from: 'j_sw_cross',
    to: 'j_w_mid',
    cp: { x: 798, y: 738 },
    defaultCondition: 'good',
    repairCost: 0,
  },
  {
    id: 'e_w_main',
    from: 'j_w_mid',
    to: 'w_box',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'W',
    label: 'Wydawka / Wywrot (W)',
  },
  {
    id: 'e_w_to_p',
    from: 'w_box',
    to: 'j_w_xover',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'W',
  },
  {
    id: 'e_w_xover_to_p',
    from: 'j_w_xover',
    to: 'j_p_w',
    defaultCondition: 'good',
    repairCost: 0,
  },
  {
    id: 'e_w_to_kmw_diag',
    from: 'j_w_xover',
    to: 'j_kmw_merge',
    cp: { x: 798, y: 876 },
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Przejście między torami (R22 ↔ R23)',
  },
  {
    id: 'e_w_bot_stub',
    from: 'j_p_w',
    to: 'buf_w_bot',
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Odbojnica — Czysta Woda',
  },

  // === KP (Komora Paliw - 2 tory równoległe) & Z (Zajezdnia) ===
  {
    id: 'e_kp_lead',
    from: 'j_kp_split',
    to: 'j_kp_entry',
    cp: { x: 832, y: 830 },
    defaultCondition: 'good',
    repairCost: 0,
    label: 'Dojazd do KP / Z',
  },
  {
    id: 'e_kp_1_curve',
    from: 'j_kp_entry',
    to: 'kp_1_bot',
    cp: { x: 924, y: 844 },
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'KP',
  },
  {
    id: 'e_kp_1_bay',
    from: 'kp_1_bot',
    to: 'kp_1_top',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'KP',
    label: 'KP Tor 1 (paliwo)',
  },
  {
    id: 'e_kp_mid',
    from: 'j_kp_entry',
    to: 'j_z_kp2',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'KP',
  },
  {
    id: 'e_kp_2_curve',
    from: 'j_z_kp2',
    to: 'kp_2_bot',
    cp: { x: 966, y: 834 },
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'KP',
  },
  {
    id: 'e_kp_2_bay',
    from: 'kp_2_bot',
    to: 'kp_2_top',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'KP',
    label: 'KP Tor 2 (puste)',
  },
  {
    id: 'e_z_lead',
    from: 'j_z_kp2',
    to: 'z_stop',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'Z',
    label: 'Zajezdnia LDS (Z)',
  },
  {
    id: 'e_z_tail',
    from: 'z_stop',
    to: 'buf_z',
    defaultCondition: 'good',
    repairCost: 0,
    zone: 'Z',
  },
];

/**
 * Definicje rozjazdów (zwrotnic) z poprawionym R5 (odbojnica od strony szybu S),
 * rozdzieloną lewą mijanką S i krótszym łukiem obejścia wokół szybu S.
 */
export const SWITCH_DEFS: SwitchDef[] = [
  {
    id: 'sw_12',
    nodeId: 'j_12',
    trunkEdge: 'e_m_low_1',
    mainEdge: 'e_12_to_13',
    divergeEdge: 'e_12_to_15',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 100,
    label: '12',
  },
  {
    id: 'sw_13',
    nodeId: 'j_13',
    trunkEdge: 'e_13_to_wr',
    mainEdge: 'e_12_to_13',
    divergeEdge: 'e_13_to_14',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 100,
    label: '13',
  },
  {
    id: 'sw_14',
    nodeId: 'j_14',
    trunkEdge: 'e_m_top_1',
    mainEdge: 'e_14_to_15',
    divergeEdge: 'e_13_to_14',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 100,
    label: '14',
  },
  {
    id: 'sw_15',
    nodeId: 'j_15',
    trunkEdge: 'e_15_mid',
    mainEdge: 'e_14_to_15',
    divergeEdge: 'e_12_to_15',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 100,
    label: '15',
  },
  {
    id: 'sw_15k',
    nodeId: 'j_15_k',
    trunkEdge: 'e_15_mid',
    mainEdge: 'e_15_to_buf',
    divergeEdge: 'e_15_to_k',
    initialState: 1,
    defaultResistance: 1,
    upgradeCost: 100,
    label: '16',
  },
  {
    id: 'sw_5',
    nodeId: 'j_5',
    trunkEdge: 'e_m_to_s_j',
    mainEdge: 'e_5_to_7',
    divergeEdge: 'e_5_to_6',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 90,
    label: '5',
  },
  {
    id: 'sw_6',
    nodeId: 'j_6',
    trunkEdge: 'e_5_to_6',
    mainEdge: 'e_6_to_10',
    divergeEdge: 'e_6_to_8',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 90,
    label: '6',
  },
  {
    id: 'sw_7',
    nodeId: 'j_7',
    trunkEdge: 'e_7_to_9',
    mainEdge: 'e_5_to_7',
    divergeEdge: 'e_7_to_r',
    initialState: 0,
    defaultResistance: 2,
    upgradeCost: 120,
    label: '7',
  },
  {
    id: 'sw_9',
    nodeId: 'j_9',
    trunkEdge: 'e_7_to_9',
    mainEdge: 'e_9_to_11',
    divergeEdge: 'e_9_to_10',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 90,
    label: '9',
  },
  {
    id: 'sw_10',
    nodeId: 'j_10',
    trunkEdge: 'e_m_top_1',
    mainEdge: 'e_6_to_10',
    divergeEdge: 'e_9_to_10',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 90,
    label: '10',
  },
  {
    id: 'sw_11',
    nodeId: 'j_11',
    trunkEdge: 'e_9_to_11',
    mainEdge: 'e_11_to_wye',
    divergeEdge: 'e_m_wye_r',
    initialState: 1,
    defaultResistance: 1,
    upgradeCost: 100,
    label: '11',
  },
  {
    id: 'sw_wye_l',
    nodeId: 'm_wye_l',
    trunkEdge: 'e_m_low_1',
    mainEdge: 'e_11_to_wye',
    divergeEdge: 'e_m_wye_l',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 90,
    label: 'T1',
  },
  {
    id: 'sw_m_left',
    nodeId: 'j_l_top',
    trunkEdge: 'e_cross_l',
    mainEdge: 'e_m_wye_r',
    divergeEdge: 'e_m_wye_l',
    initialState: 0,
    defaultResistance: 3, // ciężki rozjazd!
    upgradeCost: 150,
    label: '17',
  },
  {
    id: 'sw_f_branch',
    nodeId: 'j_l_split_f',
    trunkEdge: 'e_l_drop',
    mainEdge: 'e_f_lead',
    divergeEdge: 'e_l_inner_1',
    initialState: 1,
    defaultResistance: 1,
    upgradeCost: 90,
    label: '18 (Zjazd F)',
  },
  {
    id: 'sw_f_siding',
    nodeId: 'f_top',
    trunkEdge: 'e_f_lead',
    mainEdge: 'e_f_mid',
    divergeEdge: 'e_f_cross_diag',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 90,
    label: '19 (Tor F)',
  },
  {
    id: 'sw_f_cross',
    nodeId: 'l_main_j',
    trunkEdge: 'e_l_inner_3',
    mainEdge: 'e_l_inner_2',
    divergeEdge: 'e_f_cross_diag',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 90,
    label: '20 (Łącznik F)',
  },
  {
    id: 'sw_p_branch',
    nodeId: 'j_p_top',
    trunkEdge: 'e_l_inner_4',
    mainEdge: 'e_p_loop',
    divergeEdge: 'e_p_spur',
    initialState: 0,
    defaultResistance: 4, // bardzo ciężki zardzewiały rozjazd!
    upgradeCost: 180,
    label: '21 (PBK P)',
  },
  {
    id: 'sw_s_4',
    nodeId: 'j_s_4',
    trunkEdge: 'e_m_to_s_j',
    mainEdge: 'e_s_left_1',
    divergeEdge: 'e_s_diag_4_3',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 90,
    label: '4',
  },
  {
    id: 'sw_s_3',
    nodeId: 'j_s_3',
    trunkEdge: 'e_s_3_to_2',
    mainEdge: 'e_s_top_stub',
    divergeEdge: 'e_s_diag_4_3',
    initialState: 1,
    defaultResistance: 1,
    upgradeCost: 100,
    label: '3',
  },
  {
    id: 'sw_s_2',
    nodeId: 'j_s_2',
    trunkEdge: 'e_s_3_to_2',
    mainEdge: 'e_s_2_to_1',
    divergeEdge: 'e_s_bypass',
    initialState: 1, // domyślnie na skręt w łuk obejścia (ciężki rozjazd)
    defaultResistance: 3, // ciężki rozjazd na obejście szybu S!
    upgradeCost: 160,
    label: '2',
  },
  {
    id: 'sw_s_1',
    nodeId: 'j_s_1',
    trunkEdge: 'e_s_shaft_in',
    mainEdge: 'e_s_2_to_1',
    divergeEdge: 'e_s_mijanka_2',
    initialState: 1, // zawsze na skręt z toru pustych do klatki szybu S
    defaultResistance: 1,
    upgradeCost: 90,
    label: '1',
  },
  {
    id: 'sw_w_branch',
    nodeId: 'j_s_bot',
    trunkEdge: 'e_s_shaft_out',
    mainEdge: 'e_s_after_bypass',
    divergeEdge: 'e_w_lead',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 100,
    label: '21 (Szyb-W)',
  },
  {
    id: 'sw_s_bypass_bot',
    nodeId: 'j_s_bypass_bot',
    trunkEdge: 'e_s_to_cross',
    mainEdge: 'e_s_after_bypass',
    divergeEdge: 'e_s_bypass',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 110,
    label: '22 (Powrót łuku)',
  },
  {
    id: 'sw_w_cross',
    nodeId: 'j_sw_cross',
    trunkEdge: 'e_s_to_cross',
    mainEdge: 'e_sw_to_kp',
    divergeEdge: 'e_sw_cross_diag',
    initialState: 0,
    defaultResistance: 2,
    upgradeCost: 120,
    label: '23 (Krzyż. W)',
  },
  {
    id: 'sw_w_merge',
    nodeId: 'j_w_mid',
    trunkEdge: 'e_w_main',
    mainEdge: 'e_w_upper',
    divergeEdge: 'e_sw_cross_diag',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 90,
    label: '24 (Wydawka)',
  },
  {
    id: 'sw_w_to_kmw',
    nodeId: 'j_w_xover',
    trunkEdge: 'e_w_xover_to_p',
    mainEdge: 'e_w_to_p',
    divergeEdge: 'e_w_to_kmw_diag',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 90,
    label: '27 (W → tor 2)',
  },
  {
    id: 'sw_p_return',
    nodeId: 'j_p_w',
    trunkEdge: 'e_w_xover_to_p',
    mainEdge: 'e_w_bot_stub',
    divergeEdge: 'e_p_loop',
    initialState: 1,
    defaultResistance: 1,
    upgradeCost: 90,
    label: '28 (Łuk P-W)',
  },
  {
    id: 'sw_kp_lead',
    nodeId: 'j_kp_split',
    trunkEdge: 'e_sw_to_kp',
    mainEdge: 'e_kp_lead',
    divergeEdge: 'e_kp_to_kmw_mid',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 100,
    label: '25 (Wjazd KP/KMW)',
  },
  {
    id: 'sw_kmw_merge',
    nodeId: 'j_kmw_merge',
    trunkEdge: 'e_kp_to_kmw_mid',
    mainEdge: 'e_s_bot_stub',
    divergeEdge: 'e_w_to_kmw_diag',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 90,
    label: '26 (Wjazd KMW)',
  },
  {
    id: 'sw_kp_inner',
    nodeId: 'j_kp_entry',
    trunkEdge: 'e_kp_lead',
    mainEdge: 'e_kp_mid',
    divergeEdge: 'e_kp_1_curve',
    initialState: 0,
    defaultResistance: 3, // ciężki rozjazd na paliwie!
    upgradeCost: 150,
    label: '29 (KP Tor 1)',
  },
  {
    id: 'sw_kp_outer',
    nodeId: 'j_z_kp2',
    trunkEdge: 'e_kp_mid',
    mainEdge: 'e_z_lead',
    divergeEdge: 'e_kp_2_curve',
    initialState: 0,
    defaultResistance: 1,
    upgradeCost: 100,
    label: '30 (KP Tor 2/Z)',
  },
];

/** Strefy robocze odwzorowane na powiększonej mapie */
export const ZONE_DEFS: ZoneDef[] = [
  {
    id: 'M',
    name: 'Materiały',
    shortName: 'M',
    x: 338,
    y: 56,
    w: 146,
    h: 64,
    labelX: 374,
    labelY: 88,
    color: '#38bdf8',
    edges: ['e_m_top_1', 'e_m_low_1', 'e_11_to_wye', 'e_9_to_11'],
    note: 'Ciąg 5–11 w stronę krzyżownicy (12–15), WR i K',
  },
  {
    id: 'KMW',
    name: 'KMW — Komora Materiałów Wybuchowych (wjazd)',
    shortName: 'KMW',
    x: 800,
    y: 1040,
    w: 32,
    h: 34,
    labelX: 866,
    labelY: 1056,
    color: '#ef4444',
    edges: ['e_s_bot_stub'],
    note: 'Tylko wjazd / wyjazd z materiałami wybuchowymi',
  },
  {
    id: 'F',
    name: 'Firma — rampa (kontenery)',
    shortName: 'F',
    x: 388,
    y: 576,
    w: 34,
    h: 90,
    labelX: 405,
    labelY: 621,
    color: '#3b82f6',
    edges: ['e_f_mid', 'e_f_bot'],
    note: 'Rampa rozładunku ręcznego — odstawianie kontenerów',
  },
  {
    id: 'P',
    name: 'PBK',
    shortName: 'P',
    x: 632,
    y: 724,
    w: 38,
    h: 54,
    labelX: 651,
    labelY: 751,
    color: '#a855f7',
    edges: ['e_p_spur'],
  },
  {
    id: 'W',
    name: 'Wydawka (rozbiórka maszyn)',
    shortName: 'W',
    x: 684,
    y: 786,
    w: 92,
    h: 98,
    labelX: 744,
    labelY: 796,
    color: '#f59e0b',
    edges: ['e_w_main', 'e_w_to_p'],
    note: 'Poszerzona Wydawka W — kanał do rozbiórki maszyn i załadunku na platformy',
  },
  {
    id: 'S',
    name: 'Szyb (Zjazdy / Wywóz)',
    shortName: 'S',
    x: 800,
    y: 378,
    w: 28,
    h: 32,
    labelX: 814,
    labelY: 394,
    color: '#10b981',
    edges: ['e_s_shaft_in', 'e_s_shaft_out'],
  },
  {
    id: 'KP',
    name: 'Komora Paliw',
    shortName: 'KP',
    x: 902,
    y: 646,
    w: 88,
    h: 146,
    labelX: 946,
    labelY: 704,
    color: '#f59e0b',
    edges: ['e_kp_1_bay', 'e_kp_2_bay'],
  },
  {
    id: 'Z',
    name: 'Zajezdnia LDS',
    shortName: 'Z',
    x: 976,
    y: 890,
    w: 90,
    h: 62,
    labelX: 1021,
    labelY: 964,
    color: '#eab308',
    edges: ['e_z_lead', 'e_z_tail'],
  },
  {
    id: 'R',
    name: 'Oddział Rząpie (R)',
    shortName: 'R',
    x: 696,
    y: 144,
    w: 52,
    h: 112,
    labelX: 742,
    labelY: 224,
    color: '#a8a29e',
    edges: ['e_7_to_r'],
  },
  {
    id: 'WR',
    name: 'Wywrot rząpiowy (WR)',
    shortName: 'WR',
    x: 34,
    y: 94,
    w: 170,
    h: 34,
    labelX: 120,
    labelY: 128,
    color: '#f59e0b',
    edges: ['e_13_to_wr'],
  },
];

/** Lokalne źródła oświetlenia dopasowane do powiększonego układu */
export const LAMP_DEFS: LampDef[] = [
  { id: 'lamp_wr', x: 108, y: 112, radius: 124, color: '#fde68a' },
  { id: 'lamp_z', x: 1002, y: 906, radius: 152, color: '#fbbf24' },
  { id: 'lamp_kp', x: 946, y: 718, radius: 148, color: '#f59e0b' },
  { id: 'lamp_s', x: 814, y: 412, radius: 138, color: '#fde68a' },
  { id: 'lamp_s_empty_gate', x: 786, y: 288, radius: 125, color: '#fde68a' },
  { id: 'lamp_s_34', x: 804, y: 184, radius: 112, color: '#fde68a' },
  { id: 'lamp_s_out', x: 814, y: 548, radius: 136, color: '#fde68a' },
  { id: 'lamp_k_road', x: 214, y: 214, radius: 145, color: '#fde68a' },
  { id: 'lamp_w', x: 736, y: 836, radius: 158, color: '#fb923c' },
  { id: 'lamp_kmw', x: 806, y: 1034, radius: 142, color: '#fbbf24' },
  // Małe światełka przy rampie Firma (F)
  { id: 'lamp_f_r1', x: 417, y: 584, radius: 44, color: '#fde68a' },
  { id: 'lamp_f_r2', x: 417, y: 608, radius: 38, color: '#93c5fd' },
  { id: 'lamp_f_r3', x: 417, y: 634, radius: 38, color: '#93c5fd' },
  { id: 'lamp_f_r4', x: 417, y: 658, radius: 44, color: '#fde68a' },
  // Ściemnione rejony 9–11, krzyżownica 12–15, Kołyska K i F — do dokupienia przy ulepszaniu torowiska:
  {
    id: 'lamp_m_911',
    x: 490,
    y: 92,
    radius: 130,
    color: '#fcd34d',
    upgradeable: true,
    cost: 130,
    label: 'Lampy przy rozjazdach 9–11 (M)',
  },
  {
    id: 'lamp_m_1215',
    x: 300,
    y: 92,
    radius: 135,
    color: '#fcd34d',
    upgradeable: true,
    cost: 140,
    label: 'Lampy na krzyżownicy 12–15',
  },
  {
    id: 'lamp_f',
    x: 438,
    y: 600,
    radius: 120,
    color: '#93c5fd',
    upgradeable: true,
    cost: 120,
    label: 'Lampa przy rampie Firma (F)',
  },
  {
    id: 'lamp_p',
    x: 632,
    y: 750,
    radius: 120,
    color: '#d8b4fe',
    upgradeable: true,
    cost: 120,
    label: 'Lampa w strefie PBK (P)',
  },
  {
    id: 'lamp_cross',
    x: 442,
    y: 322,
    radius: 136,
    color: '#fcd34d',
    upgradeable: true,
    cost: 140,
    label: 'Reflektor skrzyżowania przy 11',
  },
  {
    id: 'lamp_p_loop',
    x: 630,
    y: 904,
    radius: 124,
    color: '#fbbf24',
    upgradeable: true,
    cost: 140,
    label: 'Lampa na łuku P → W',
  },
];

// ================= GEOMETRIA ŁUKÓW I WYSZUKIWARKA =================

const nodeMap = new Map<string, TrackNode>();
for (const n of TRACK_NODES) nodeMap.set(n.id, n);

export function getNode(id: string): TrackNode {
  const n = nodeMap.get(id);
  if (!n) throw new Error(`Missing node: ${id}`);
  return n;
}

function sampleBezier(p0: Point, p1: Point, p2?: Point, p3?: Point, steps = 28): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    if (p2 && p3) {
      pts.push({
        x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
        y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
      });
    } else if (p2) {
      pts.push({
        x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
        y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
      });
    } else {
      pts.push({
        x: p0.x + (p1.x - p0.x) * t,
        y: p0.y + (p1.y - p0.y) * t,
      });
    }
  }
  return pts;
}

export const BAKED_EDGES: BakedTrackEdge[] = TRACK_EDGE_DEFS.map((def) => {
  const a = getNode(def.from);
  const b = getNode(def.to);
  const samples = def.cp
    ? def.cp2
      ? sampleBezier(a, def.cp, def.cp2, b, 36)
      : sampleBezier(a, def.cp, b, undefined, 24)
    : sampleBezier(a, b, undefined, undefined, Math.max(8, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8)));
  const cumLen: number[] = [0];
  let total = 0;
  for (let i = 1; i < samples.length; i++) {
    total += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
    cumLen.push(total);
  }
  return { ...def, samples, cumLen, length: Math.max(1, total) };
});

const edgeMap = new Map<string, BakedTrackEdge>();
for (const e of BAKED_EDGES) edgeMap.set(e.id, e);

export function getEdge(id: string): BakedTrackEdge {
  const e = edgeMap.get(id);
  if (!e) throw new Error(`Missing edge: ${id}`);
  return e;
}

/** Zwraca punkt i kąt stycznej na danym odcinku w odległości `dist` od `from` */
export function sampleEdge(edgeId: string, dist: number): { x: number; y: number; angle: number } {
  const e = getEdge(edgeId);
  const d = Math.max(0, Math.min(e.length, dist));
  let lo = 0;
  let hi = e.cumLen.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (e.cumLen[mid] <= d) lo = mid;
    else hi = mid;
  }
  const segLen = Math.max(0.0001, e.cumLen[hi] - e.cumLen[lo]);
  const t = (d - e.cumLen[lo]) / segLen;
  const p0 = e.samples[lo];
  const p1 = e.samples[hi];
  return {
    x: p0.x + (p1.x - p0.x) * t,
    y: p0.y + (p1.y - p0.y) * t,
    angle: Math.atan2(p1.y - p0.y, p1.x - p0.x),
  };
}

/** Lista wszystkich odcinków dochodzących do danego węzła */
export const NODE_EDGES: Record<string, string[]> = {};
for (const n of TRACK_NODES) NODE_EDGES[n.id] = [];
for (const e of BAKED_EDGES) {
  NODE_EDGES[e.from].push(e.id);
  NODE_EDGES[e.to].push(e.id);
}

const switchDefMap = new Map<string, SwitchDef>();
for (const s of SWITCH_DEFS) switchDefMap.set(s.id, s);

export function getSwitchDef(id: string): SwitchDef {
  const s = switchDefMap.get(id);
  if (!s) throw new Error(`Missing switch: ${id}`);
  return s;
}

export const ZONE_MAP: Record<string, ZoneDef> = {};
for (const z of ZONE_DEFS) ZONE_MAP[z.id] = z;

/**
 * Wyznacza kolejny odcinek przy przejeździe przez węzeł.
 * Zwraca również informację, czy zwrotnica była rozpruta (zły rozjazd!).
 */
export function resolveTransition(
  nodeId: string,
  incomingEdgeId: string,
  switchStates: Record<string, { state: 0 | 1 }>
): { nextEdgeId: string | null; fault: boolean } {
  const connected = NODE_EDGES[nodeId] || [];
  const others = connected.filter((id) => id !== incomingEdgeId);
  if (others.length === 0) return { nextEdgeId: null, fault: false };
  if (others.length === 1) return { nextEdgeId: others[0], fault: false };

  const inEdge = getEdge(incomingEdgeId);
  const inAtTo = inEdge.to === nodeId;
  const inSampleA = sampleEdge(incomingEdgeId, inAtTo ? Math.max(0, inEdge.length - 6) : 6);
  const inSampleB = sampleEdge(incomingEdgeId, inAtTo ? inEdge.length : 0);
  const inAng = Math.atan2(inSampleB.y - inSampleA.y, inSampleB.x - inSampleA.x);

  const pickStraightest = (candidates: string[]): string => {
    let best = candidates[0];
    let bestDiff = Infinity;
    for (const cid of candidates) {
      const ce = getEdge(cid);
      const fromStart = ce.from === nodeId;
      const pA = sampleEdge(cid, fromStart ? 0 : ce.length);
      const pB = sampleEdge(cid, fromStart ? Math.min(ce.length, 6) : Math.max(0, ce.length - 6));
      const ang = Math.atan2(pB.y - pA.y, pB.x - pA.x);
      const diff = Math.abs(Math.atan2(Math.sin(ang - inAng), Math.cos(ang - inAng)));
      if (diff < bestDiff) {
        bestDiff = diff;
        best = cid;
      }
    }
    return best;
  };

  const node = getNode(nodeId);
  if (!node.switchId) {
    return { nextEdgeId: pickStraightest(others), fault: false };
  }
  const sw = getSwitchDef(node.switchId);
  const active = switchStates[sw.id]?.state ?? sw.initialState;
  const activeBranch = active === 0 ? sw.mainEdge : sw.divergeEdge;

  if (incomingEdgeId === sw.trunkEdge) {
    return { nextEdgeId: activeBranch, fault: false };
  }
  if (incomingEdgeId === activeBranch) {
    return { nextEdgeId: sw.trunkEdge, fault: false };
  }
  // Dodatkowe tory obejściowe/węzły 4-kierunkowe wpięte w ten sam punkt
  if (incomingEdgeId !== sw.mainEdge && incomingEdgeId !== sw.divergeEdge) {
    return { nextEdgeId: pickStraightest(others), fault: false };
  }
  // Wjazd "pod włos" na zablokowany/źle ustawiony rozjazd (rozprucie)!
  return { nextEdgeId: null, fault: true };
}
