/**
 * Road network: links (directed road segments with lanes), lanes, connections between links,
 * stop lines with signal heads, and the geometry used to draw them.
 *
 * Coordinates are metres with y pointing down (screen convention). Lane 0 is the rightmost lane
 * in the direction of travel.
 */
import type { CrossingObserver } from "./detectors.ts";
import type { SignalController } from "./signals.ts";
import type { Vehicle } from "./vehicle.ts";

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export type LinkGeometry =
  | { readonly kind: "line"; readonly from: Vec2; readonly to: Vec2 }
  | {
      readonly kind: "arc";
      readonly center: Vec2;
      readonly radius: number;
      /** Angle (radians) of the point at x = 0. */
      readonly startAngle: number;
      /** Angle swept over the link's length (radians); positive is clockwise on screen. */
      readonly sweep: number;
    }
  | { readonly kind: "polyline"; readonly points: readonly Vec2[] };

/** Where a link continues: a lane of another link, entered at `offset` metres from its start. */
export interface Connection {
  readonly link: Link;
  readonly lane: number;
  readonly offset: number;
}

/** A stop line at the end of a link, controlled by one signal group of a controller. */
export interface SignalHead {
  readonly controller: SignalController;
  readonly group: number;
}

export type LinkEnd = "exit" | "wrap" | "connect";

export class Lane {
  readonly link: Link;
  readonly index: number;
  /** Vehicles sorted by position, upstream first. */
  vehicles: Vehicle[] = [];
  /** The lane exists for start <= x <= end (an acceleration lane is shorter than its link). */
  start: number;
  end: number;
  /** Vehicles must leave this lane before `end`: they see a standing virtual obstacle there. */
  closesAtEnd = false;
  /** May vehicles in this lane change to the lane on their left (index + 1) / right (index - 1)? */
  allowLeft = true;
  allowRight = true;
  /** Detectors on this lane, told when a vehicle's front crosses their position. */
  readonly observers: CrossingObserver[] = [];

  constructor(link: Link, index: number) {
    this.link = link;
    this.index = index;
    this.start = 0;
    this.end = link.length;
  }
}

export class Link {
  readonly id: string;
  readonly length: number;
  readonly lanes: Lane[];
  readonly end: LinkEnd;
  geometry: LinkGeometry;
  /** Outgoing connections and their turning weights (used when end is "connect"). */
  readonly outgoing: Array<{ readonly to: Connection; readonly weight: number }> = [];
  /** Stop line at the end of the link, or null when traffic flows through freely. */
  signal: SignalHead | null = null;
  /** Lane width used for drawing (m). */
  laneWidth = 3.5;

  constructor(init: { id: string; length: number; lanes: number; end: LinkEnd; geometry: LinkGeometry }) {
    if (!(init.length > 0)) throw new RangeError(`link ${init.id}: length must be > 0`);
    if (!(Number.isInteger(init.lanes) && init.lanes >= 1)) throw new RangeError(`link ${init.id}: lanes must be a positive integer`);
    this.id = init.id;
    this.length = init.length;
    this.end = init.end;
    this.geometry = init.geometry;
    this.lanes = [];
    for (let i = 0; i < init.lanes; i++) this.lanes.push(new Lane(this, i));
  }

  get periodic(): boolean {
    return this.end === "wrap";
  }

  /** Add a downstream connection with a relative turning weight. */
  connect(to: Connection, weight = 1): this {
    if (this.end !== "connect") throw new Error(`link ${this.id} does not end in a connection`);
    if (!(to.lane >= 0 && to.lane < to.link.lanes.length)) throw new RangeError(`link ${this.id}: lane ${to.lane} does not exist on ${to.link.id}`);
    if (!(weight > 0)) throw new RangeError(`link ${this.id}: turning weight must be > 0`);
    this.outgoing.push({ to, weight });
    return this;
  }

  vehicleCount(): number {
    let n = 0;
    for (const lane of this.lanes) n += lane.vehicles.length;
    return n;
  }
}

/** Index of the first vehicle whose position is greater than x (binary search on a sorted lane). */
export function upperBound(vehicles: readonly Vehicle[], x: number): number {
  let lo = 0;
  let hi = vehicles.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((vehicles[mid] as Vehicle).x > x) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Index of the first vehicle whose position is at least x. */
export function lowerBound(vehicles: readonly Vehicle[], x: number): number {
  let lo = 0;
  let hi = vehicles.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((vehicles[mid] as Vehicle).x >= x) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Insert a vehicle into a lane, keeping the lane sorted by position. */
export function insertSorted(vehicles: Vehicle[], veh: Vehicle): void {
  const i = upperBound(vehicles, veh.x);
  if (i === vehicles.length) vehicles.push(veh);
  else vehicles.splice(i, 0, veh);
}

export interface Pose {
  readonly x: number;
  readonly y: number;
  /** Direction of travel (radians, screen convention: 0 = +x, pi/2 = +y). */
  readonly heading: number;
}

/** Total drawn length of a polyline. */
function polylineLength(points: readonly Vec2[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Vec2;
    const b = points[i] as Vec2;
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

/**
 * Position on a link's geometry at distance `s` along it (scaled to the link's length) and `lateral`
 * metres to the left of the centre line.
 */
export function poseAt(link: Link, s: number, lateral: number): Pose {
  const g = link.geometry;
  const f = Math.min(1, Math.max(0, s / link.length));
  let x: number;
  let y: number;
  let heading: number;
  if (g.kind === "line") {
    const dx = g.to.x - g.from.x;
    const dy = g.to.y - g.from.y;
    heading = Math.atan2(dy, dx);
    x = g.from.x + dx * f;
    y = g.from.y + dy * f;
  } else if (g.kind === "arc") {
    const angle = g.startAngle + g.sweep * f;
    x = g.center.x + g.radius * Math.cos(angle);
    y = g.center.y + g.radius * Math.sin(angle);
    heading = angle + (g.sweep >= 0 ? Math.PI / 2 : -Math.PI / 2);
  } else {
    const pts = g.points;
    const target = f * polylineLength(pts);
    let acc = 0;
    let i = 1;
    for (; i < pts.length - 1; i++) {
      const a = pts[i - 1] as Vec2;
      const b = pts[i] as Vec2;
      const seg = Math.hypot(b.x - a.x, b.y - a.y);
      if (acc + seg >= target) break;
      acc += seg;
    }
    const a = pts[i - 1] as Vec2;
    const b = pts[i] as Vec2;
    const seg = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const t = Math.min(1, Math.max(0, (target - acc) / seg));
    heading = Math.atan2(b.y - a.y, b.x - a.x);
    x = a.x + (b.x - a.x) * t;
    y = a.y + (b.y - a.y) * t;
  }
  // Left of travel in y-down coordinates is (sin h, -cos h) rotated: (dy, -dx) for unit direction.
  const lx = Math.sin(heading);
  const ly = -Math.cos(heading);
  return { x: x + lx * lateral, y: y + ly * lateral, heading };
}

/** Lateral offset (m, left positive) of the centre of a lane. */
export function laneOffset(link: Link, lane: number): number {
  return (lane - (link.lanes.length - 1) / 2) * link.laneWidth;
}
