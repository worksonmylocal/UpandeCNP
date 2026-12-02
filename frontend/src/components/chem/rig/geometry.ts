/**
 * The A/B fertigation rig in world units (about a centimetre each): x along the header, y from the tanks toward
 * the viewer, z up, the skid's deck at z = 0. Every static path is built once here; the live component only moves
 * what moves (stirrer marks, injector rods, the precipitate) and redraws what the mix changes (level, tint).
 */
import {
  circleRing, extrude, sideSeam, fitProjection, insetPlan, iso, knurl, onTop, pathOf, planOutline, radialTicks, sideArc,
  sideMatrix, slabOf, translateAlong, type Flat, type Plan, type Point3, type Projection,
} from "./kit/iso-kit";

export const WIDTH = 640;
export const HEIGHT = 340;
export const AZIMUTH = 57;
const RAD = Math.PI / 180;

// -- layout ------------------------------------------------------------------------------------------------------
export const PLATE: Plan = { x: -184, y: -53, w: 312, d: 129, r: 5 };
const PLATE_H = 4;
const RUNNER_Y = [-40, 62];
const RUNNER: (y: number) => Plan = (y) => ({ x: -180, y: y - 6, w: 304, d: 12, r: 1 });

export const TANK_R = 27;
export const TANK_Z = 2;
export const TANK_TOP = 66;
export const LEVEL_MIN = 8;
export const LEVEL_MAX = 60;
export const TANKS = { A: { cx: -88, cy: -20 }, B: { cx: -12, cy: -20 } } as const;
export type TankKey = keyof typeof TANKS;
const LID_TOP = TANK_TOP + 3;
export const OUTLET_Z = 9;
export const SLUDGE_TOP = TANK_Z + 4;

export const INJ_Y = 66;
const DOSE_R = 5;
const BELL_R = 8.5;
const BELL_Z = 20;
const BELL_TOP = 44;
export const ROD_REST = 4;
const SLEEVE_Z = 2;
const SLEEVE_H = 4.4;
const SCALE_Z = 15.5;
export const ROD_STROKE = 4;

export const HY = 38;
export const HZ = 24;
const HR = 4;
const HEADER_X0 = -178;
const HEADER_X1 = 118;

// -- camera -------------------------------------------------------------------------------------------------------
const box = ({ x, y, w, d }: Plan, z0: number, z1: number): Point3[] => {
  const out: Point3[] = [];
  for (const px of [x, x + w]) for (const py of [y, y + d]) for (const z of [z0, z1]) out.push([px, py, z]);
  return out;
};
export const P: Projection = fitProjection([
  ...box(PLATE, -14, 0),
  ...Object.values(TANKS).flatMap(({ cx, cy }) => box({ x: cx - TANK_R, y: cy - TANK_R, w: TANK_R * 2, d: TANK_R * 2, r: 0 }, 0, LID_TOP + 20)),
], WIDTH, HEIGHT, { pad: 8, azimuth: AZIMUTH });

export const at = (p: Point3): Flat => iso(p, P);
/** The direction the viewer looks from, as an angle in the floor plane (degrees). */
export const FACING = AZIMUTH;

// -- helpers ------------------------------------------------------------------------------------------------------
const solid = (plan: Plan, z: number, h: number, steps = 6, bevel = 0) => slabOf(plan, z, h, P, steps, bevel);
const cyl = (cx: number, cy: number, r: number, z: number, h: number, steps = 40, bevel = 0) =>
  extrude(circleRing(cx, cy, r, steps), z, h, P, { convex: true, bevel });
const hex = (cx: number, cy: number, r: number, z: number, h: number) => extrude(circleRing(cx, cy, r, 6), z, h, P, { convex: true });
/** A pipe along x (a slab rounded to its radius). */
const rodX = (x0: number, x1: number, y: number, z: number, r: number) => solid({ x: x0, y: y - r, w: x1 - x0, d: r * 2, r: r * 0.98 }, z - r, r * 2, 8);
/** A pipe along y. */
const rodY = (y0: number, y1: number, x: number, z: number, r: number) => solid({ x: x - r, y: y0, w: r * 2, d: y1 - y0, r: r * 0.98 }, z - r, r * 2, 8);
const seg = (a: Point3, b: Point3) => pathOf([at(a), at(b)]);
const join = (parts: string[]) => parts.filter(Boolean).join("");

/** A point on a vertical cylinder's surface at angle `deg` (plan angle, 0 = +x). */
export const onCyl = (cx: number, cy: number, r: number, deg: number, z: number): Point3 => [cx + r * Math.cos(deg * RAD), cy + r * Math.sin(deg * RAD), z];
/** An arc around a vertical cylinder at height z. */
export const arcOn = (cx: number, cy: number, r: number, d0: number, d1: number, z: number, steps = 24) =>
  pathOf(Array.from({ length: steps + 1 }, (_, i) => at(onCyl(cx, cy, r, d0 + ((d1 - d0) * i) / steps, z))));
/** The front (seen) part of a cylinder's side between two heights, as a closed path. */
export const frontPatch = (cx: number, cy: number, r: number, z0: number, z1: number, steps = 36) => {
  const pts: Flat[] = [];
  for (let i = 0; i <= steps; i++) pts.push(at(onCyl(cx, cy, r, FACING - 90 + (180 * i) / steps, z0)));
  for (let i = steps; i >= 0; i--) pts.push(at(onCyl(cx, cy, r, FACING - 90 + (180 * i) / steps, z1)));
  return pathOf(pts, true);
};
/** The seen half of a ring around a vertical cylinder (a molded hoop, a band, a level line): silhouette to silhouette. */
export const hoop = (cx: number, cy: number, r: number, z: number) => sideArc(cx, cy, r, z, P, 36);

// -- the skid -----------------------------------------------------------------------------------------------------
const FEET = [[-172, -40], [116, -40], [-172, 62], [116, 62]] as const;
const pocket = (x0: number, x1: number) => {
  const y = RUNNER_Y[1]! + 6;
  return pathOf([at([x0, y, -10.5]), at([x1, y, -10.5]), at([x1, y, -5.5]), at([x0, y, -5.5])], true);
};
const plateScrews: Point3[] = [];
for (let x = PLATE.x + 10; x <= PLATE.x + PLATE.w - 9; x += 46) plateScrews.push([x, PLATE.y + PLATE.d - 4.5, 0]);
for (const x of [PLATE.x + 10, PLATE.x + PLATE.w - 10]) plateScrews.push([x, PLATE.y + 4.5, 0]);

const NAMEPLATE: Plan = { x: 56, y: 54, w: 40, d: 12, r: 1.5 };

export const SKID = {
  halo: solid(PLATE, -14, PLATE_H + 10).fill,
  feet: FEET.map(([x, y]) => cyl(x, y, 5, -14, 2.2, 24)),
  runners: RUNNER_Y.map((y) => solid(RUNNER(y), -12, 8, 3, 0.4)),
  pockets: join([pocket(-140, -110), pocket(-40, -10), pocket(60, 90)]),
  runnerSeam: seg([-180, RUNNER_Y[1]! + 6, -6], [124, RUNNER_Y[1]! + 6, -6]),
  plate: solid(PLATE, -PLATE_H, PLATE_H, 6, 1),
  groove: planOutline(insetPlan(PLATE, 3.5), 0, P),
  screws: plateScrews.map(at),
  nameplate: solid(NAMEPLATE, 0, 0.6, 3),
  nameRule: join([0, 1, 2].map((row) => onTop([[NAMEPLATE.x + 5, NAMEPLATE.y + 3.4 + row * 2.6], [NAMEPLATE.x + (row === 1 ? 24 : 33), NAMEPLATE.y + 3.4 + row * 2.6]], 0.6, P))),
  nameScrews: [at([NAMEPLATE.x + 2.2, NAMEPLATE.y + NAMEPLATE.d / 2, 0.6]), at([NAMEPLATE.x + NAMEPLATE.w - 2.2, NAMEPLATE.y + NAMEPLATE.d / 2, 0.6])],
};

// -- a stock tank -------------------------------------------------------------------------------------------------
const SIGHT_DEG = 4;
const SIGHT_OUT = 3.6;
const SCALE_DEG = 14;

export function tankArt(key: TankKey) {
  const { cx, cy } = TANKS[key];
  const tubeX = cx + (TANK_R + SIGHT_OUT) * Math.cos(SIGHT_DEG * RAD);
  const tubeY = cy + (TANK_R + SIGHT_OUT) * Math.sin(SIGHT_DEG * RAD);
  const ticksMinor: string[] = [];
  const ticksMajor: string[] = [];
  let lastTick = LEVEL_MIN + 2;
  for (let i = 0, z = LEVEL_MIN + 2; z <= LEVEL_MAX - 1; i++, z += 2.5) {
    lastTick = z;
    (i % 5 === 0 ? ticksMajor : ticksMinor).push(arcOn(cx, cy, TANK_R, SCALE_DEG, SCALE_DEG + (i % 5 === 0 ? 7 : 4), z, 3));
  }
  const bolts: Flat[] = [];
  for (let i = 0; i < 16; i++) bolts.push(at(onCyl(cx, cy, TANK_R - 1.4, i * 22.5 + 11, LID_TOP)));
  const hatch = { x: cx - 13, y: cy - 8 };
  const motor = { x: cx + 3, y: cy + 4 };
  const outY = cy + TANK_R;
  return {
    key,
    plinth: cyl(cx, cy, TANK_R + 2, 0, TANK_Z, 48, 0.4),
    body: cyl(cx, cy, TANK_R, TANK_Z, TANK_TOP - TANK_Z, 56),
    hoops: join([24, 46].map((z) => hoop(cx, cy, TANK_R, z))),
    footHoop: hoop(cx, cy, TANK_R, TANK_Z + 1.4),
    scaleRule: pathOf(Array.from({ length: 13 }, (_, i) => at(onCyl(cx, cy, TANK_R, SCALE_DEG, LEVEL_MIN + 2 + (i * (lastTick - LEVEL_MIN - 2)) / 12)))),
    ticksMinor: join(ticksMinor),
    ticksMajor: join(ticksMajor),
    // the level sight tube on two elbow ports
    ports: [LEVEL_MIN, LEVEL_MAX].map((z) => rodX(cx + TANK_R - 0.6, tubeX, tubeY, z, 1.1)),
    tubeCaps: [cyl(tubeX, tubeY, 2, LEVEL_MIN - 2.4, 1.6, 20), cyl(tubeX, tubeY, 2, LEVEL_MAX + 0.8, 1.6, 20)],
    tube: cyl(tubeX, tubeY, 1.45, LEVEL_MIN - 0.8, LEVEL_MAX - LEVEL_MIN + 1.6, 20),
    tubeAt: { x: tubeX, y: tubeY },
    lid: cyl(cx, cy, TANK_R + 1, TANK_TOP, LID_TOP - TANK_TOP, 56, 0.6),
    lidRing: onTop(circleRing(cx, cy, TANK_R - 3.2, 56), LID_TOP, P, true),
    bolts,
    hatch: cyl(hatch.x, hatch.y, 7, LID_TOP, 2, 32, 0.4),
    hatchRing: onTop(circleRing(hatch.x, hatch.y, 5.2, 32), LID_TOP + 2, P, true),
    hatchKnob: cyl(hatch.x, hatch.y, 1.8, LID_TOP + 2, 1.6, 16),
    mount: solid({ x: motor.x - 7, y: motor.y - 7, w: 14, d: 14, r: 1.5 }, LID_TOP, 1.6, 4, 0.3),
    mountScrews: [[-5, -5], [5, -5], [-5, 5], [5, 5]].map(([dx, dy]) => at([motor.x + dx!, motor.y + dy!, LID_TOP + 1.6])),
    motor: cyl(motor.x, motor.y, 6, LID_TOP + 1.6, 15, 40),
    fins: knurl(motor.x, motor.y, 6, LID_TOP + 3.6, LID_TOP + 13.6, 36, P),
    finBand: hoop(motor.x, motor.y, 6, LID_TOP + 3.6),
    finBandTop: hoop(motor.x, motor.y, 6, LID_TOP + 13.6),
    cap: cyl(motor.x, motor.y, 6.5, LID_TOP + 16.6, 2.4, 40, 0.4),
    motorAt: { x: motor.x, y: motor.y, z: LID_TOP + 19 },
    terminal: solid({ x: motor.x + 5.2, y: motor.y - 3.6, w: 5.4, d: 7.2, r: 0.8 }, LID_TOP + 6, 6.4, 3, 0.3),
    terminalScrews: [at([motor.x + 10.6, motor.y - 2, LID_TOP + 10.6]), at([motor.x + 10.6, motor.y + 2, LID_TOP + 10.6])],
    lamp: cyl(motor.x + 7.9, motor.y, 1.5, LID_TOP + 12.4, 1.6, 16),
    lampAt: at([motor.x + 7.9, motor.y, LID_TOP + 14]),
    // outlet: nipple, ball valve with its lever, then the suction line to the injector
    nipple: rodY(outY - 1, outY + 4, cx, OUTLET_Z, 2),
    valve: solid({ x: cx - 3.6, y: outY + 4, w: 7.2, d: 6.4, r: 1.2 }, OUTLET_Z - 3.6, 7.2, 3, 0.4),
    valveStem: cyl(cx, outY + 7.2, 0.9, OUTLET_Z + 3.6, 1.4, 12),
    lever: solid({ x: cx - 1, y: outY + 6.2, w: 10, d: 2, r: 0.8 }, OUTLET_Z + 5, 1.1, 3),
    suction: rodY(outY + 10.4, INJ_Y - DOSE_R - 1.8, cx, OUTLET_Z, 1.3),
    suctionFlow: seg([cx, outY + 10.6, OUTLET_Z + 1.3], [cx, INJ_Y - DOSE_R - 2, OUTLET_Z + 1.3]),
  };
}
export type TankArt = ReturnType<typeof tankArt>;

/** The liquid seen through the tank wall: the front of the cylinder from the floor to the level. */
export const liquidPatch = (key: TankKey, level: number) => frontPatch(TANKS[key].cx, TANKS[key].cy, TANK_R, TANK_Z + 0.4, level);
export const sludgePatch = (key: TankKey) => frontPatch(TANKS[key].cx, TANKS[key].cy, TANK_R, TANK_Z + 0.4, SLUDGE_TOP);
export const levelLine = (key: TankKey, level: number) => hoop(TANKS[key].cx, TANKS[key].cy, TANK_R, level);
export const tubeColumn = (key: TankKey, level: number) => {
  const { tubeAt } = TANK_GEOM[key];
  return cyl(tubeAt.x, tubeAt.y, 0.85, LEVEL_MIN, Math.max(0.2, level - LEVEL_MIN), 16);
};
/** A point in the stock, from a dot's fixed scatter (0-1 each): across the seen half, out from the axis, up the stock. */
export const inStock = (key: TankKey, level: number, s: readonly number[], drift = 0): Point3 => {
  const { cx, cy } = TANKS[key];
  const deg = FACING - 70 + 140 * s[0]! + drift;
  const r = TANK_R * (0.3 + 0.62 * s[1]!);
  const z = SLUDGE_TOP + 2 + Math.max(0, level - SLUDGE_TOP - 5) * s[2]!;
  return onCyl(cx, cy, r, deg, z);
};
/** Where a product poured through the hatch falls: under the hatch, from the lid down to the stock. */
export const hatchDrop = (key: TankKey, share: number, level: number, spread: number): Point3 => {
  const { cx, cy } = TANKS[key];
  return [cx - 13 + spread * 3, cy - 8 + spread * 1.5, TANK_TOP - 1 - (TANK_TOP - 1 - level) * share];
};
/** The settled solid on the tank floor, its height a share of the most it can reach. */
export const sludgeAt = (key: TankKey, share: number) =>
  frontPatch(TANKS[key].cx, TANKS[key].cy, TANK_R, TANK_Z + 0.4, TANK_Z + 0.6 + (SLUDGE_TOP + 3 - TANK_Z) * Math.min(1, Math.max(0.02, share)));

/** The stirrer's index mark on the motor's fan cap, at angle `deg`. */
export const stirMark = (key: TankKey, deg: number) => {
  const { motorAt } = TANK_GEOM[key];
  return pathOf([at([motorAt.x, motorAt.y, motorAt.z]), at(onCyl(motorAt.x, motorAt.y, 4.6, deg, motorAt.z))]);
};

// -- the injectors ------------------------------------------------------------------------------------------------
/** The ratio scale on the dosing body: 1:50 to 1:500, logarithmic, around the seen face. */
export const RATIO_MIN = 50;
export const RATIO_MAX = 500;
const RATIO_SPAN = 76;
export const ratioDeg = (dilution: number) => {
  const d = Math.min(RATIO_MAX, Math.max(RATIO_MIN, dilution || 100));
  return FACING - RATIO_SPAN / 2 + (RATIO_SPAN * Math.log(d / RATIO_MIN)) / Math.log(RATIO_MAX / RATIO_MIN);
};

export function injectorArt(key: TankKey) {
  const cx = TANKS[key].cx;
  const majors = [50, 100, 200, 500].map((d) => ratioDeg(d));
  const minors: number[] = [];
  for (let i = 0; i <= 19; i++) {
    const deg = FACING - RATIO_SPAN / 2 + (RATIO_SPAN * i) / 19;
    if (!majors.some((m) => Math.abs(m - deg) < 2.4)) minors.push(deg);
  }
  const tick = (deg: number, len: number) => seg(onCyl(cx, INJ_Y, DOSE_R, deg, SCALE_Z), onCyl(cx, INJ_Y, DOSE_R, deg, SCALE_Z - len));
  return {
    key,
    foot: cyl(cx, INJ_Y, DOSE_R + 1.8, 0, 1.4, 32, 0.3),
    footScrews: [0, 120, 240].map((d) => at(onCyl(cx, INJ_Y, DOSE_R + 1, d + FACING, 1.4))),
    dose: cyl(cx, INJ_Y, DOSE_R, 1.4, BELL_Z - 1.4, 36),
    port: rodY(INJ_Y - DOSE_R - 2.4, INJ_Y - DOSE_R + 0.6, cx, OUTLET_Z, 2.1),
    portNut: hex(cx, INJ_Y - DOSE_R - 1.4, 2.6, OUTLET_Z - 0.6, 1.2),
    sleeve: cyl(cx, INJ_Y, DOSE_R + 0.7, SLEEVE_Z, SLEEVE_H, 36, 0.3),
    sleeveRibs: knurl(cx, INJ_Y, DOSE_R + 0.7, SLEEVE_Z, SLEEVE_Z + SLEEVE_H, 30, P),
    scaleBase: arcOn(cx, INJ_Y, DOSE_R, FACING - RATIO_SPAN / 2, FACING + RATIO_SPAN / 2, SCALE_Z, 24),
    ratioMinor: join(minors.map((d) => tick(d, 1.3))),
    ratioMajor: join(majors.map((d) => tick(d, 2.4))),
    bell: cyl(cx, INJ_Y, BELL_R, BELL_Z, BELL_TOP - BELL_Z, 44),
    bellBands: join([BELL_Z + 3, BELL_TOP - 3].map((z) => hoop(cx, INJ_Y, BELL_R, z))),
    bellClamp: cyl(cx, INJ_Y, BELL_R + 0.5, BELL_Z - 0.2, 2.2, 44, 0.3),
    dome: cyl(cx, INJ_Y, 6.4, BELL_TOP, 2.6, 40, 0.6),
    gland: cyl(cx, INJ_Y, 2.2, BELL_TOP + 2.6, 1.4, 20),
    rodTop: BELL_TOP + 4,
    rod: cyl(cx, INJ_Y, 1.05, BELL_TOP - 1, ROD_REST + 5, 16),
    rodCap: cyl(cx, INJ_Y, 1.6, BELL_TOP + 4 + ROD_REST, 1, 16),
    stubs: [cx - 4.4, cx + 4.4].map((x) => rodY(HY + HR - 0.4, INJ_Y - BELL_R + 1, x, HZ, 1.9)),
    unions: [cx - 4.4, cx + 4.4].map((x) => rodY(HY + HR + 2, HY + HR + 5, x, HZ, 2.6)),
  };
}
export type InjectorArt = ReturnType<typeof injectorArt>;
/** The ratio sleeve's index mark: where 1:dilution sits on the scale. */
export const ratioIndex = (key: TankKey, dilution: number) => {
  const cx = TANKS[key].cx;
  const deg = ratioDeg(dilution);
  return seg(onCyl(cx, INJ_Y, DOSE_R + 0.7, deg, SLEEVE_Z + SLEEVE_H), onCyl(cx, INJ_Y, DOSE_R, deg, SCALE_Z));
};
export const rodShift = (dz: number) => translateAlong(P, [0, 0, dz]);

// -- the header ---------------------------------------------------------------------------------------------------
const SUPPORTS = [-162, -50, 34, 100];
const GAUGE = { x: 14, y: HY };
const SENSOR: Plan = { x: 62, y: HY - 7, w: 26, d: 14, r: 1.6 };
const SENSOR_Z = HZ - 7;
const SENSOR_TOP = HZ + 13;
const gaugeTicks = radialTicks(GAUGE.x, GAUGE.y, 5, 16, 4, HZ + 14.2, [0.9, 1.6], P, -135 * RAD, 270 * RAD);
/** The gauge needle at a share of its scale (0.42 is the line's working pressure; a blocked filter pushes it up). */
export const gaugeNeedle = (share: number) => {
  const deg = -135 + 270 * Math.min(0.98, Math.max(0, share));
  return onTop([[GAUGE.x, GAUGE.y], [GAUGE.x + 3.8 * Math.sin(deg * RAD), GAUGE.y - 3.8 * Math.cos(deg * RAD)]], HZ + 14.2, P);
};
export const FILTER = { x: -112, y: HY, r: 7, z0: HZ + 6, z1: HZ + 28 };
/** Solids caught in the disc filter, seen through its bowl: the front of the bowl up to a share of its height. */
export const filterClog = (share: number) =>
  frontPatch(FILTER.x, FILTER.y, FILTER.r, FILTER.z0 + 0.6, FILTER.z0 + 0.6 + (FILTER.z1 - FILTER.z0 - 1.6) * Math.min(1, Math.max(0.02, share)));

export const HEADER = {
  posts: SUPPORTS.map((x) => solid({ x: x - 3, y: HY - 3, w: 6, d: 6, r: 0.8 }, 0, HZ - HR - 1.6, 3, 0.3)),
  postFeet: SUPPORTS.map((x) => solid({ x: x - 5.5, y: HY - 5.5, w: 11, d: 11, r: 1 }, 0, 1.2, 3, 0.3)),
  postScrews: SUPPORTS.flatMap((x) => [at([x - 4, HY + 4, 1.2]), at([x + 4, HY + 4, 1.2]), at([x + 4, HY - 4, 1.2])]),
  saddles: SUPPORTS.map((x) => solid({ x: x - 4, y: HY - 5, w: 8, d: 10, r: 1 }, HZ - HR - 1.6, 1.6, 3, 0.3)),
  pipe: rodX(HEADER_X0, HEADER_X1, HY, HZ, HR),
  flow: seg([HEADER_X0 + 3.2, HY, HZ + HR], [HEADER_X1, HY, HZ + HR]),
  clamps: SUPPORTS.map((x) => solid({ x: x - 1.6, y: HY - HR - 0.8, w: 3.2, d: (HR + 0.8) * 2, r: HR + 0.7 }, HZ - HR - 0.8, (HR + 0.8) * 2, 8)),
  clampBolts: SUPPORTS.map((x) => at([x + 1.6, HY + HR + 0.2, HZ])),
  inlet: solid({ x: HEADER_X0 - 3, y: HY - 7.5, w: 3, d: 15, r: 1.5 }, HZ - 7.5, 15, 3, 0.3),
  inletBolts: [[-5, -5], [5, -5], [-5, 5], [5, 5]].map(([dy, dz]) => at([HEADER_X0, HY + dy!, HZ + dz!])),
  outlet: solid({ x: HEADER_X1, y: HY - 7.5, w: 3, d: 15, r: 1.5 }, HZ - 7.5, 15, 3, 0.3),
  outletBolts: [[-5, -5], [5, -5], [-5, 5], [5, 5]].map(([dy, dz]) => at([HEADER_X1 + 3, HY + dy!, HZ + dz!])),
  // gate valve with its handwheel
  valve: solid({ x: -146, y: HY - 6, w: 12, d: 12, r: 2 }, HZ - 6.5, 13, 4, 0.5),
  valveBolts: [at([-144, HY + 6, HZ + 6.5]), at([-136, HY + 6, HZ + 6.5]), at([-144, HY - 4, HZ + 6.5]), at([-136, HY - 4, HZ + 6.5])],
  bonnet: cyl(-140, HY, 3.4, HZ + 6.5, 7, 28, 0.3),
  stem: cyl(-140, HY, 0.9, HZ + 13.5, 4.5, 12),
  wheel: cyl(-140, HY, 7, HZ + 18, 1.5, 44, 0.3),
  wheelRim: onTop(circleRing(-140, HY, 5.4, 40), HZ + 19.5, P, true),
  wheelKnurl: knurl(-140, HY, 7, HZ + 18, HZ + 19.5, 44, P, 0.2),
  spokes: join([30, 150, 270].map((d) => onTop([[-140 + 1.4 * Math.cos(d * RAD), HY + 1.4 * Math.sin(d * RAD)], [-140 + 5.4 * Math.cos(d * RAD), HY + 5.4 * Math.sin(d * RAD)]], HZ + 19.5, P))),
  hub: cyl(-140, HY, 1.6, HZ + 19.5, 0.9, 14),
  // disc filter on its tee
  filterTee: solid({ x: -118, y: HY - 6, w: 12, d: 12, r: 5.6 }, HZ - 6, 12, 8, 0.3),
  filter: cyl(-112, HY, 7, HZ + 6, 22, 44),
  filterSeams: join([HZ + 10, HZ + 13].map((z) => hoop(-112, HY, 7, z))),
  filterBand: cyl(-112, HY, 7.6, HZ + 20, 3, 44, 0.3),
  filterBandBolt: hex(-112 + 7.6 * Math.cos((FACING + 40) * RAD), HY + 7.6 * Math.sin((FACING + 40) * RAD), 1.2, HZ + 20.3, 2.4),
  filterCap: cyl(-112, HY, 5.6, HZ + 28, 2.4, 36, 0.5),
  bleed: cyl(-112, HY, 1.1, HZ + 30.4, 1.6, 12),
  // pressure gauge on a stem
  gaugeStem: cyl(GAUGE.x, GAUGE.y, 1.3, HZ + HR - 0.4, 6.4, 14),
  gaugeHex: hex(GAUGE.x, GAUGE.y, 2.5, HZ + HR + 1.4, 1.8),
  gauge: cyl(GAUGE.x, GAUGE.y, 6.2, HZ + 10.2, 4, 40, 0.4),
  gaugeBezel: onTop(circleRing(GAUGE.x, GAUGE.y, 5.5, 40), HZ + 14.2, P, true),
  gaugeMinor: gaugeTicks.minor,
  gaugeMajor: gaugeTicks.major,
  gaugeHub: at([GAUGE.x, GAUGE.y, HZ + 14.2]),
  // EC / pH cell with its display and two probes
  sensor: solid(SENSOR, SENSOR_Z, SENSOR_TOP - SENSOR_Z, 4, 0.6),
  sensorSeam: sideSeam(SENSOR, SENSOR_TOP - 3, P, 4),
  display: pathOf([
    at([SENSOR.x + 3, SENSOR.y + SENSOR.d, SENSOR_TOP - 5.5]), at([SENSOR.x + SENSOR.w - 3, SENSOR.y + SENSOR.d, SENSOR_TOP - 5.5]),
    at([SENSOR.x + SENSOR.w - 3, SENSOR.y + SENSOR.d, SENSOR_Z + 4]), at([SENSOR.x + 3, SENSOR.y + SENSOR.d, SENSOR_Z + 4]),
  ], true),
  displayText: sideMatrix([SENSOR.x + SENSOR.w - 5, SENSOR.y + SENSOR.d], SENSOR_TOP - 13.2, P, "left"),
  displayUnit: sideMatrix([SENSOR.x + SENSOR.w - 5, SENSOR.y + SENSOR.d], SENSOR_TOP - 8.6, P, "left"),
  displayLabel: sideMatrix([SENSOR.x + 5, SENSOR.y + SENSOR.d], SENSOR_TOP - 8.6, P, "left"),
  sensorScrews: [at([SENSOR.x + 1.6, SENSOR.y + SENSOR.d, SENSOR_TOP - 1.5]), at([SENSOR.x + SENSOR.w - 1.6, SENSOR.y + SENSOR.d, SENSOR_TOP - 1.5]),
    at([SENSOR.x + 1.6, SENSOR.y + SENSOR.d, SENSOR_Z + 1.5]), at([SENSOR.x + SENSOR.w - 1.6, SENSOR.y + SENSOR.d, SENSOR_Z + 1.5])],
  glands: [68, 82].map((x) => hex(x, HY, 2.4, SENSOR_TOP, 1.8)),
  probes: [68, 82].map((x) => cyl(x, HY, 1.4, SENSOR_TOP + 1.8, 9, 16)),
  probeCaps: [68, 82].map((x) => cyl(x, HY, 1.8, SENSOR_TOP + 10.8, 1.6, 16, 0.3)),
};

export const TANK_GEOM: Record<TankKey, TankArt> = { A: tankArt("A"), B: tankArt("B") };
export const INJECTORS: Record<TankKey, InjectorArt> = { A: injectorArt("A"), B: injectorArt("B") };
