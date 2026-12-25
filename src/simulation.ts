/**
 * The simulation engine: time stepping of all vehicles on a network.
 *
 * One step of length dt:
 *   1. signal controllers update to the current time;
 *   2. sources generate arrivals (Poisson) and insert waiting vehicles where there is room;
 *   3. every vehicle's IDM acceleration is computed from its leader, a lane end or a stop line;
 *   4. MOBIL lane changes on multi-lane links (the three vehicles involved are recomputed);
 *   5. ballistic integration, v' = max(0, v + a dt), as recommended by Treiber and Kanagaraj (2015);
 *   6. vehicles past the end of a link wrap (ring), leave (exit) or move to the next link.
 *
 * The run is deterministic: one seed fixes every random draw, iteration orders are fixed, and
 * Math.random is never used.
 */
import { LoopDetector } from "./detectors.ts";
import { equilibriumSpeed } from "./equilibrium.ts";
import { type DriverParams, idmAcceleration, MAX_DECELERATION, validateDriverParams } from "./idm.ts";
import { type LaneChangeParams, MOBIL_DEFAULT, mobilIncentive, mobilSafe, validateLaneChangeParams } from "./mobil.ts";
import { type Connection, type Lane, Link, insertSorted, lowerBound, upperBound } from "./network.ts";
import { Rng } from "./rng.ts";
import type { SignalController, SignalState } from "./signals.ts";
import { type TripRecord, Vehicle, type VehicleKind } from "./vehicle.ts";

export interface SimulationOptions {
  /** Time step (s). Default 0.25 s, the update step of Kesting et al. (2007). */
  readonly dt?: number;
  readonly seed?: number;
  /** Minimum time between two lane changes of one vehicle (s). Default 3 s. */
  readonly laneChangeCooldown?: number;
  /** Largest deceleration a driver accepts to stop at an amber light (m/s^2). Default 3 m/s^2. */
  readonly amberDecel?: number;
  /** Keep a record of every vehicle that leaves the network. Default true. */
  readonly recordTrips?: boolean;
  /** How far ahead a driver looks past an empty next link for a stop line (m). Default 250 m. */
  readonly lookAhead?: number;
}

export interface VehicleSpec {
  readonly kind?: VehicleKind;
  readonly driver: DriverParams;
  readonly laneChange?: LaneChangeParams;
}

export interface SourceSpec {
  readonly id: string;
  readonly link: Link;
  /** Lanes vehicles may enter; default all lanes of the link. */
  readonly lanes?: readonly number[];
  /** Mean arrival rate, vehicles per hour (Poisson arrivals). */
  readonly ratePerHour: number;
  /** Draws the parameters of each new vehicle from the source's own random stream. */
  readonly vehicle: (rng: Rng) => VehicleSpec;
  /** Speed at which vehicles enter when the road ahead is free (m/s); default the driver's v0. */
  readonly entrySpeed?: number;
}

/** A generated vehicle that has not entered the network yet. */
export interface WaitingVehicle {
  /** Generation (arrival) time (s). */
  readonly time: number;
  readonly spec: VehicleSpec;
  readonly routeSeed: number;
}

/**
 * Generates vehicles at the upstream end of a link; vehicles that cannot enter yet wait in a queue.
 * A vehicle's parameters and route seed are drawn when it arrives, so they do not depend on when
 * it manages to enter (useful for comparing controllers with common random numbers).
 */
export class Source {
  readonly id: string;
  readonly link: Link;
  readonly lanes: readonly number[];
  readonly entrySpeed: number | undefined;
  private readonly make: (rng: Rng) => VehicleSpec;
  private readonly rng: Rng;
  private rate: number;
  private nextArrival: number;
  /** Vehicles waiting to enter, oldest first (a "vertical" queue outside the network). */
  readonly waiting: WaitingVehicle[] = [];
  generated = 0;

  constructor(spec: SourceSpec, rng: Rng, time: number) {
    if (!(spec.ratePerHour >= 0)) throw new RangeError(`source ${spec.id}: rate must be >= 0`);
    this.id = spec.id;
    this.link = spec.link;
    this.lanes = spec.lanes ?? spec.link.lanes.map((l) => l.index);
    for (const l of this.lanes) {
      if (!(l >= 0 && l < spec.link.lanes.length)) throw new RangeError(`source ${spec.id}: lane ${l} does not exist`);
    }
    this.entrySpeed = spec.entrySpeed;
    this.make = spec.vehicle;
    this.rng = rng;
    this.rate = spec.ratePerHour / 3600;
    this.nextArrival = time + this.rng.exponential(this.rate);
  }

  get ratePerHour(): number {
    return this.rate * 3600;
  }

  /** Change the arrival rate from `time` on (arrivals are memoryless, so the next one is redrawn). */
  setRate(ratePerHour: number, time: number): void {
    if (!(ratePerHour >= 0)) throw new RangeError(`source ${this.id}: rate must be >= 0`);
    this.rate = ratePerHour / 3600;
    this.nextArrival = time + this.rng.exponential(this.rate);
  }

  /** Arrivals up to `time`. */
  arrive(time: number): void {
    while (this.nextArrival <= time) {
      const spec = this.make(this.rng);
      const routeSeed = this.rng.nextUint32();
      this.waiting.push({ time: this.nextArrival, spec, routeSeed });
      this.generated += 1;
      this.nextArrival += this.rng.exponential(this.rate);
    }
  }
}

export interface SimulationStats {
  entered: number;
  exited: number;
  laneChanges: number;
  /** Vehicles that crossed a stop line while it showed red (should stay 0). */
  redLightViolations: number;
}

export interface LaneChangeEvent {
  readonly time: number;
  readonly vehicle: number;
  readonly link: string;
  readonly from: number;
  readonly to: number;
  readonly x: number;
}

export class Simulation {
  readonly dt: number;
  readonly seed: number;
  readonly laneChangeCooldown: number;
  readonly amberDecel: number;
  readonly lookAhead: number;
  readonly recordTrips: boolean;
  /** Random stream for scenario construction (initial jitter, perturbations). */
  readonly rng: Rng;
  private readonly sourceRng: Rng;

  time = 0;
  steps = 0;
  readonly links: Link[] = [];
  readonly sources: Source[] = [];
  readonly controllers: SignalController[] = [];
  readonly detectors: LoopDetector[] = [];
  readonly trips: TripRecord[] = [];
  readonly stats: SimulationStats = { entered: 0, exited: 0, laneChanges: 0, redLightViolations: 0 };
  /** Called for every lane change when set (measurement and drawing). */
  onLaneChange: ((e: LaneChangeEvent) => void) | null = null;

  private nextId = 1;
  private sGap = 0;
  private sV = 0;

  constructor(options: SimulationOptions = {}) {
    this.dt = options.dt ?? 0.25;
    if (!(this.dt > 0 && this.dt <= 2)) throw new RangeError(`dt must be in (0, 2] s, got ${this.dt}`);
    this.seed = options.seed ?? 1;
    this.laneChangeCooldown = options.laneChangeCooldown ?? 3;
    this.amberDecel = options.amberDecel ?? 3;
    this.lookAhead = options.lookAhead ?? 250;
    this.recordTrips = options.recordTrips ?? true;
    const root = new Rng(this.seed);
    this.rng = root.fork();
    this.sourceRng = root.fork();
  }

  addLink(link: Link): Link {
    if (this.links.some((l) => l.id === link.id)) throw new Error(`duplicate link id ${link.id}`);
    this.links.push(link);
    return link;
  }

  addController(c: SignalController): SignalController {
    this.controllers.push(c);
    return c;
  }

  addSource(spec: SourceSpec): Source {
    if (!this.links.includes(spec.link)) throw new Error(`source ${spec.id}: link ${spec.link.id} is not in the simulation`);
    const s = new Source(spec, this.sourceRng.fork(), this.time);
    this.sources.push(s);
    return s;
  }

  /** Attach a loop detector at `position` on one lane (or every lane when lane is omitted). */
  addDetector(id: string, link: Link, position: number, lane?: number): LoopDetector {
    if (!(position > 0 && position <= link.length)) throw new RangeError(`detector ${id}: position must be in (0, ${link.length}]`);
    const det = new LoopDetector(id, position);
    const lanes = lane === undefined ? link.lanes : [link.lanes[lane]];
    for (const l of lanes) {
      if (!l) throw new RangeError(`detector ${id}: lane ${lane} does not exist`);
      l.observers.push(det);
    }
    this.detectors.push(det);
    return det;
  }

  /** Place a vehicle directly (scenario setup). The lane stays sorted. */
  addVehicle(spec: VehicleSpec, link: Link, lane: number, x: number, v: number): Vehicle {
    const ln = link.lanes[lane];
    if (!ln) throw new RangeError(`lane ${lane} does not exist on ${link.id}`);
    if (!(x >= 0 && x <= link.length)) throw new RangeError(`position ${x} is outside link ${link.id}`);
    const veh = this.createVehicle(spec, this.rng.nextUint32(), link, lane, x, Math.max(0, v), this.time);
    insertSorted(ln.vehicles, veh);
    return veh;
  }

  private createVehicle(spec: VehicleSpec, routeSeed: number, link: Link, lane: number, x: number, v: number, departTime: number): Vehicle {
    const veh = new Vehicle({
      id: this.nextId++,
      kind: spec.kind ?? "car",
      driver: validateDriverParams(spec.driver),
      laneChange: validateLaneChangeParams(spec.laneChange ?? MOBIL_DEFAULT),
      rng: new Rng(routeSeed),
      link,
      lane,
      x,
      v,
      departTime,
      enterTime: this.time,
    });
    veh.freeFlowTime += (link.length - x) / veh.driver.v0;
    this.chooseNext(veh);
    this.stats.entered += 1;
    return veh;
  }

  /** Force a vehicle to brake at `decel` (m/s^2) for `duration` seconds: a perturbation. */
  brake(veh: Vehicle, decel: number, duration: number): void {
    veh.brakeDecel = Math.min(MAX_DECELERATION, Math.max(0, decel));
    veh.brakeUntil = this.time + duration;
  }

  /** All vehicles, link by link, lane by lane, upstream first. */
  *vehicles(): IterableIterator<Vehicle> {
    for (const link of this.links) for (const lane of link.lanes) yield* lane.vehicles;
  }

  get vehicleCount(): number {
    let n = 0;
    for (const link of this.links) for (const lane of link.lanes) n += lane.vehicles.length;
    return n;
  }

  /** Vehicles generated but still waiting to enter, over all sources. */
  get waitingCount(): number {
    let n = 0;
    for (const s of this.sources) n += s.waiting.length;
    return n;
  }

  /** Advance by `seconds` (rounded to whole steps). */
  run(seconds: number): void {
    const n = Math.round(seconds / this.dt);
    for (let i = 0; i < n; i++) this.step();
  }

  step(): void {
    for (const c of this.controllers) c.update(this.time);
    for (const s of this.sources) this.feed(s);
    this.computeAccelerations();
    for (const link of this.links) if (link.lanes.length > 1) this.changeLanes(link);
    this.integrate();
    this.transfer();
    this.steps += 1;
    this.time = this.steps * this.dt;
  }

  // ---------------------------------------------------------------- route choice

  private chooseNext(veh: Vehicle): void {
    const link = veh.link;
    if (link.end !== "connect" || link.outgoing.length === 0) {
      veh.next = null;
      return;
    }
    if (link.outgoing.length === 1) {
      veh.next = (link.outgoing[0] as { to: Connection }).to;
      return;
    }
    let total = 0;
    for (const o of link.outgoing) total += o.weight;
    let u = veh.rng.next() * total;
    for (const o of link.outgoing) {
      u -= o.weight;
      if (u < 0) {
        veh.next = o.to;
        return;
      }
    }
    veh.next = (link.outgoing[link.outgoing.length - 1] as { to: Connection }).to;
  }

  // ---------------------------------------------------------------- sources

  private feed(src: Source): void {
    src.arrive(this.time);
    while (src.waiting.length > 0) {
      // Lane with the most room at the entry; lower index wins ties.
      let bestLane = -1;
      let bestSpace = Number.NEGATIVE_INFINITY;
      let bestLead: Vehicle | null = null;
      for (const li of src.lanes) {
        const arr = (src.link.lanes[li] as Lane).vehicles;
        const first = arr[0];
        const space = first ? first.x - first.length : Number.POSITIVE_INFINITY;
        if (space > bestSpace) {
          bestSpace = space;
          bestLane = li;
          bestLead = first ?? null;
        }
      }
      const head = src.waiting[0] as WaitingVehicle;
      const d = head.spec.driver;
      if (!(bestSpace >= d.s0 + 2)) break;
      let v = src.entrySpeed ?? d.v0;
      // Wait in the entry queue until the gap is long enough to follow the vehicle ahead at its own
      // speed (capped by the entry speed). Entering slower would make the entry itself a bottleneck
      // whose outflow is that of a standing queue, below the capacity of the road.
      if (bestLead && equilibriumSpeed(d, bestSpace) < Math.min(v, bestLead.v) - 0.5) break;
      if (bestLead) {
        v = Math.min(v, equilibriumSpeed(d, bestSpace));
        // Never enter faster than allows matching the leader's speed with comfortable braking.
        v = Math.min(v, bestLead.v + Math.sqrt(2 * d.b * Math.max(0, bestSpace - d.s0)));
      }
      src.waiting.shift();
      const veh = this.createVehicle(head.spec, head.routeSeed, src.link, bestLane, 0, Math.max(0, v), head.time);
      insertSorted((src.link.lanes[bestLane] as Lane).vehicles, veh);
    }
  }

  // ---------------------------------------------------------------- longitudinal model

  /** Leader beyond the last vehicle of a lane; result in this.sGap / this.sV. */
  private downstream(veh: Vehicle, link: Link, lane: Lane): void {
    const L = link.length;
    if (link.end === "wrap") {
      const first = lane.vehicles[0] as Vehicle;
      this.sGap = first.x + L - first.length - veh.x;
      this.sV = first.v;
      return;
    }
    const c = veh.next;
    if (link.end === "exit" || c === null) {
      this.sGap = Number.POSITIVE_INFINITY;
      this.sV = veh.v;
      return;
    }
    const dist = L - veh.x;
    const target = c.link.lanes[c.lane] as Lane;
    const arr = target.vehicles;
    const j = lowerBound(arr, c.offset);
    if (j < arr.length) {
      const lead = arr[j] as Vehicle;
      this.sGap = dist + (lead.x - lead.length - c.offset);
      this.sV = lead.v;
      return;
    }
    if (target.closesAtEnd) {
      this.sGap = dist + (target.end - c.offset);
      this.sV = 0;
      return;
    }
    const sig = c.link.signal;
    const toLine = dist + (c.link.length - c.offset);
    if (sig && toLine < this.lookAhead) {
      const st = sig.controller.state(sig.group);
      if (st !== "green" && this.mustStop(veh, toLine, st)) {
        this.sGap = toLine;
        this.sV = 0;
        return;
      }
    }
    this.sGap = Number.POSITIVE_INFINITY;
    this.sV = veh.v;
  }

  /** Does the driver stop for a non-green light `d` metres ahead? */
  private mustStop(veh: Vehicle, d: number, state: SignalState): boolean {
    if (d <= 0) return false;
    const need = (veh.v * veh.v) / (2 * d);
    return need <= (state === "amber" ? this.amberDecel : MAX_DECELERATION);
  }

  private computeAccelerations(): void {
    const t = this.time;
    for (const link of this.links) {
      const sig = link.signal;
      const sigState: SignalState = sig ? sig.controller.state(sig.group) : "green";
      for (const lane of link.lanes) {
        const arr = lane.vehicles;
        const n = arr.length;
        for (let i = 0; i < n; i++) {
          const veh = arr[i] as Vehicle;
          let gap: number;
          let leadV: number;
          if (i + 1 < n) {
            const lead = arr[i + 1] as Vehicle;
            gap = lead.x - lead.length - veh.x;
            leadV = lead.v;
          } else {
            this.downstream(veh, link, lane);
            gap = this.sGap;
            leadV = this.sV;
          }
          if (lane.closesAtEnd) {
            const d = lane.end - veh.x;
            if (d < gap) {
              gap = d;
              leadV = 0;
            }
          }
          if (sigState === "green") {
            veh.signalDecision = 0;
          } else {
            const d = link.length - veh.x;
            // Decide once per amber/red: a driver who can stop comfortably stops, one who cannot goes on.
            if (veh.signalDecision === 0) veh.signalDecision = this.mustStop(veh, d, sigState) ? 1 : 2;
            if (veh.signalDecision === 1 && d < gap) {
              gap = d;
              leadV = 0;
            }
          }
          veh.gap = gap;
          veh.leadV = leadV;
          let acc = idmAcceleration(veh.driver, veh.v, gap, veh.v - leadV);
          if (veh.brakeUntil > t) acc = Math.min(acc, -veh.brakeDecel);
          veh.acc = acc;
        }
      }
    }
  }

  // ---------------------------------------------------------------- lane changes (MOBIL)

  private changeLanes(link: Link): void {
    const L = link.length;
    const periodic = link.end === "wrap";
    const candidates: Vehicle[] = [];
    for (const lane of link.lanes) for (const veh of lane.vehicles) candidates.push(veh);
    for (const veh of candidates) {
      if (this.time - veh.lastLaneChange < this.laneChangeCooldown) continue;
      const lane = link.lanes[veh.lane] as Lane;
      const cur = lane.vehicles;
      // Position of veh in its lane (binary search, then step over equal positions).
      let ci = upperBound(cur, veh.x) - 1;
      while (ci >= 0 && cur[ci] !== veh) ci -= 1;
      if (ci < 0) continue;

      // Old follower and what it would do once veh has left.
      let old: Vehicle | null = null;
      let oldGapNew = 0;
      if (ci > 0) old = cur[ci - 1] as Vehicle;
      else if (periodic && cur.length > 1) old = cur[cur.length - 1] as Vehicle;
      let oldAccNew = 0;
      if (old) {
        if (periodic && cur.length === 2) {
          oldGapNew = L - old.length; // it would follow itself around the ring
          oldAccNew = idmAcceleration(old.driver, old.v, oldGapNew, 0);
        } else {
          let gapO = veh.x - veh.length - old.x;
          if (gapO < -L / 2) gapO += L;
          oldGapNew = gapO + veh.length + veh.gap;
          oldAccNew = idmAcceleration(old.driver, old.v, oldGapNew, old.v - veh.leadV);
        }
      }

      let bestIncentive = 0;
      let bestTarget = -1;
      let bestGap = 0;
      let bestLeadV = 0;
      let bestAcc = 0;
      let bestFol: Vehicle | null = null;
      let bestFolGap = 0;
      let bestFolAcc = 0;
      let bestIdx = 0;
      for (const dir of [1, -1]) {
        if (dir === 1 && !lane.allowLeft) continue;
        if (dir === -1 && !lane.allowRight) continue;
        const ti = veh.lane + dir;
        const target = link.lanes[ti];
        if (!target) continue;
        if (veh.x < target.start || veh.x > target.end) continue;
        const arr = target.vehicles;
        const idx = upperBound(arr, veh.x);
        let gapC: number;
        let vC: number;
        if (idx < arr.length) {
          const l = arr[idx] as Vehicle;
          gapC = l.x - l.length - veh.x;
          vC = l.v;
        } else if (periodic && arr.length > 0) {
          const l = arr[0] as Vehicle;
          gapC = l.x + L - l.length - veh.x;
          vC = l.v;
        } else {
          gapC = Number.POSITIVE_INFINITY;
          vC = veh.v;
        }
        if (target.closesAtEnd) {
          const d = target.end - veh.x;
          if (d < gapC) {
            gapC = d;
            vC = 0;
          }
        }
        if (!(gapC > 0)) continue;
        let fol: Vehicle | null = null;
        let gapF = Number.POSITIVE_INFINITY;
        if (idx > 0) {
          fol = arr[idx - 1] as Vehicle;
          gapF = veh.x - veh.length - fol.x;
        } else if (periodic && arr.length > 0) {
          fol = arr[arr.length - 1] as Vehicle;
          gapF = veh.x + L - veh.length - fol.x;
        }
        let folAccNew = 0;
        if (fol) {
          if (!(gapF > 0)) continue;
          folAccNew = idmAcceleration(fol.driver, fol.v, gapF, fol.v - veh.v);
          if (!mobilSafe(veh.laneChange, folAccNew)) continue;
        }
        const selfNew = idmAcceleration(veh.driver, veh.v, gapC, veh.v - vC);
        const politeness = lane.closesAtEnd ? 0 : veh.laneChange.politeness;
        const incentive = mobilIncentive(
          veh.laneChange,
          {
            self: veh.acc,
            selfNew,
            oldFollower: old ? old.acc : 0,
            oldFollowerNew: old ? oldAccNew : 0,
            newFollower: fol ? fol.acc : 0,
            newFollowerNew: fol ? folAccNew : 0,
          },
          politeness,
        );
        if (incentive > bestIncentive) {
          bestIncentive = incentive;
          bestTarget = ti;
          bestGap = gapC;
          bestLeadV = vC;
          bestAcc = selfNew;
          bestFol = fol;
          bestFolGap = gapF;
          bestFolAcc = folAccNew;
          bestIdx = idx;
        }
      }
      if (bestTarget < 0) continue;

      // Apply the change and recompute the three vehicles concerned.
      const from = veh.lane;
      cur.splice(ci, 1);
      const tArr = (link.lanes[bestTarget] as Lane).vehicles;
      tArr.splice(bestIdx, 0, veh);
      if (old) {
        old.acc = oldAccNew;
        old.gap = oldGapNew;
        old.leadV = veh.leadV;
      }
      veh.lane = bestTarget;
      veh.acc = veh.brakeUntil > this.time ? Math.min(bestAcc, -veh.brakeDecel) : bestAcc;
      veh.gap = bestGap;
      veh.leadV = bestLeadV;
      veh.lastLaneChange = this.time;
      if (bestFol) {
        bestFol.acc = bestFolAcc;
        bestFol.gap = bestFolGap;
        bestFol.leadV = veh.v;
      }
      this.stats.laneChanges += 1;
      if (this.onLaneChange) {
        this.onLaneChange({ time: this.time, vehicle: veh.id, link: link.id, from, to: bestTarget, x: veh.x });
      }
    }
  }

  // ---------------------------------------------------------------- integration

  private integrate(): void {
    const dt = this.dt;
    const t = this.time;
    for (const link of this.links) {
      const L = link.length;
      const periodic = link.end === "wrap";
      for (const lane of link.lanes) {
        const obs = lane.observers;
        for (const veh of lane.vehicles) {
          const v = veh.v;
          const a = veh.acc;
          let vNew = v + a * dt;
          let dx: number;
          if (vNew < 0) {
            // Ballistic update with a stop inside the step: the vehicle halts after v^2 / (2|a|).
            dx = a < 0 ? (-v * v) / (2 * a) : 0;
            vNew = 0;
          } else {
            dx = v * dt + 0.5 * a * dt * dt;
          }
          const xOld = veh.x;
          const xNew = xOld + dx;
          veh.x = xNew;
          veh.v = vNew;
          veh.odometer += dx;
          if (veh.moving) {
            if (vNew < 0.5) {
              veh.moving = false;
              veh.stops += 1;
            }
          } else if (vNew > 2) {
            veh.moving = true;
          }
          if (obs.length > 0 && dx > 0) {
            for (const o of obs) {
              const p = o.position;
              const ahead = xOld < p && xNew >= p;
              if (ahead || (periodic && xNew >= L && xNew - L >= p)) {
                // Time by linear interpolation over the step; past the end of a ring the distance
                // to the detector is p + L - xOld, not p - xOld (which gave a time one lap early).
                o.record(veh, t + (dt * (ahead ? p - xOld : p + L - xOld)) / dx);
              }
            }
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------- link ends

  private transfer(): void {
    for (const link of this.links) {
      const L = link.length;
      for (const lane of link.lanes) {
        const arr = lane.vehicles;
        if (link.end === "wrap") {
          while (arr.length > 0 && (arr[arr.length - 1] as Vehicle).x >= L) {
            const veh = arr.pop() as Vehicle;
            veh.x -= L;
            arr.unshift(veh);
          }
          continue;
        }
        while (arr.length > 0 && (arr[arr.length - 1] as Vehicle).x >= L) {
          const veh = arr.pop() as Vehicle;
          const sig = link.signal;
          if (sig && sig.controller.state(sig.group) === "red") this.stats.redLightViolations += 1;
          const c = veh.next;
          if (link.end === "exit" || c === null) {
            this.exit(veh);
            continue;
          }
          const overshoot = veh.x - L;
          veh.link = c.link;
          veh.lane = c.lane;
          veh.x = c.offset + overshoot;
          veh.signalDecision = 0;
          veh.freeFlowTime += (c.link.length - c.offset) / veh.driver.v0;
          this.chooseNext(veh);
          insertSorted((c.link.lanes[c.lane] as Lane).vehicles, veh);
        }
      }
    }
  }

  private exit(veh: Vehicle): void {
    this.stats.exited += 1;
    if (this.recordTrips) {
      this.trips.push({
        id: veh.id,
        kind: veh.kind,
        departTime: veh.departTime,
        enterTime: veh.enterTime,
        exitTime: this.time + this.dt,
        distance: veh.odometer,
        freeFlowTime: veh.freeFlowTime,
        stops: veh.stops,
      });
    }
  }

  // ---------------------------------------------------------------- checks

  /**
   * Smallest bumper-to-bumper gap between consecutive vehicles on any lane (m); negative means two
   * vehicles overlap (a collision). Gaps across link ends are not included.
   */
  minimumGap(): number {
    let min = Number.POSITIVE_INFINITY;
    for (const link of this.links) {
      for (const lane of link.lanes) {
        const arr = lane.vehicles;
        for (let i = 0; i + 1 < arr.length; i++) {
          const a = arr[i] as Vehicle;
          const b = arr[i + 1] as Vehicle;
          const g = b.x - b.length - a.x;
          if (g < min) min = g;
        }
        if (link.end === "wrap" && arr.length > 1) {
          const last = arr[arr.length - 1] as Vehicle;
          const first = arr[0] as Vehicle;
          const g = first.x + link.length - first.length - last.x;
          if (g < min) min = g;
        }
      }
    }
    return min;
  }

  /** FNV-1a hash (hex) of time, every vehicle's id, lane, position and speed, and signal states. */
  stateHash(): string {
    const buf = new DataView(new ArrayBuffer(8));
    let h = 0x811c9dc5;
    const mixByte = (b: number): void => {
      h ^= b;
      h = Math.imul(h, 0x01000193) >>> 0;
    };
    const mixNumber = (x: number): void => {
      buf.setFloat64(0, x);
      for (let i = 0; i < 8; i++) mixByte(buf.getUint8(i));
    };
    mixNumber(this.time);
    for (const link of this.links) {
      for (const lane of link.lanes) {
        mixNumber(lane.vehicles.length);
        for (const veh of lane.vehicles) {
          mixNumber(veh.id);
          mixNumber(veh.lane);
          mixNumber(veh.x);
          mixNumber(veh.v);
        }
      }
    }
    for (const c of this.controllers) {
      for (let g = 0; g < 8; g++) mixByte(c.state(g).charCodeAt(0));
    }
    for (const s of this.sources) mixNumber(s.waiting.length);
    return h.toString(16).padStart(8, "0");
  }
}

