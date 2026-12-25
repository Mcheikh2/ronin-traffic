/**
 * Traffic signal controllers.
 *
 * A controller drives several signal groups (one per approach). A phase gives green to a set of
 * groups; phases run in a fixed sequence, separated by an amber interval and an all-red interval.
 *
 * - FixedTimeController: pre-timed greens; the state is a function of time only.
 * - ActuatedController: fully actuated, isolated control with stop-line presence detection:
 *   a minimum green, extension while vehicles keep occupying the detection zone (a phase "gaps out"
 *   when the zone stays empty for the passage time) and a maximum green timed from the first
 *   conflicting call ("max out"). Terms follow NCHRP Report 812, Signal Timing Manual, 2nd ed. (2015).
 * - webster(): fixed-time cycle and splits from F. V. Webster, Traffic Signal Settings (1958).
 */
export type SignalState = "green" | "amber" | "red";

export interface Phase {
  /** Signal groups that are green in this phase. */
  readonly groups: readonly number[];
}

export interface SignalController {
  readonly id: string;
  readonly kind: "fixed" | "actuated";
  readonly phases: readonly Phase[];
  state(group: number): SignalState;
  /** Advance to `time` (s). `Simulation.step()` calls this first, with the time at the start of the step. */
  update(time: number): void;
  /** Index of the phase whose green, amber or all-red is running. */
  readonly currentPhase: number;
  /** Seconds the current interval has been running. */
  readonly intervalElapsed: number;
  /** "green" | "amber" | "allred" of the current phase. */
  readonly interval: "green" | "amber" | "allred";
}

export interface FixedTimePlan {
  /** Green time of each phase (s). */
  readonly greens: readonly number[];
  readonly amber: number;
  readonly allRed: number;
  /** Shift of the cycle start (s). */
  readonly offset: number;
}

function groupCount(phases: readonly Phase[]): number {
  let n = 0;
  for (const ph of phases) for (const g of ph.groups) n = Math.max(n, g + 1);
  return n;
}

function validatePhases(id: string, phases: readonly Phase[]): void {
  if (phases.length < 2) throw new RangeError(`controller ${id}: needs at least two phases`);
  const seen = new Set<number>();
  for (const ph of phases) {
    if (ph.groups.length === 0) throw new RangeError(`controller ${id}: a phase serves no signal group`);
    for (const g of ph.groups) {
      if (!(Number.isInteger(g) && g >= 0)) throw new RangeError(`controller ${id}: bad signal group ${g}`);
      if (seen.has(g)) throw new RangeError(`controller ${id}: signal group ${g} is in two phases`);
      seen.add(g);
    }
  }
}

export class FixedTimeController implements SignalController {
  readonly id: string;
  readonly kind = "fixed" as const;
  readonly phases: readonly Phase[];
  readonly plan: FixedTimePlan;
  readonly cycle: number;
  private readonly states: SignalState[];
  currentPhase = 0;
  intervalElapsed = 0;
  interval: "green" | "amber" | "allred" = "green";

  constructor(id: string, phases: readonly Phase[], plan: FixedTimePlan) {
    validatePhases(id, phases);
    if (plan.greens.length !== phases.length) throw new RangeError(`controller ${id}: one green time per phase is needed`);
    for (const g of plan.greens) if (!(g > 0)) throw new RangeError(`controller ${id}: green times must be > 0`);
    if (!(plan.amber >= 0 && plan.allRed >= 0)) throw new RangeError(`controller ${id}: amber and all-red must be >= 0`);
    this.id = id;
    this.phases = phases;
    this.plan = plan;
    this.cycle = plan.greens.reduce((s, g) => s + g + plan.amber + plan.allRed, 0);
    this.states = new Array<SignalState>(groupCount(phases)).fill("red");
    this.update(0);
  }

  update(time: number): void {
    let tau = (time + this.plan.offset) % this.cycle;
    if (tau < 0) tau += this.cycle;
    this.states.fill("red");
    for (let i = 0; i < this.phases.length; i++) {
      const g = this.plan.greens[i] as number;
      const span = g + this.plan.amber + this.plan.allRed;
      if (tau < span) {
        this.currentPhase = i;
        let state: SignalState;
        if (tau < g) {
          this.interval = "green";
          this.intervalElapsed = tau;
          state = "green";
        } else if (tau < g + this.plan.amber) {
          this.interval = "amber";
          this.intervalElapsed = tau - g;
          state = "amber";
        } else {
          this.interval = "allred";
          this.intervalElapsed = tau - g - this.plan.amber;
          state = "red";
        }
        for (const grp of (this.phases[i] as Phase).groups) this.states[grp] = state;
        return;
      }
      tau -= span;
    }
  }

  state(group: number): SignalState {
    return this.states[group] ?? "red";
  }
}

export interface ActuatedSettings {
  readonly minGreen: number;
  readonly maxGreen: number;
  /** Passage (gap) time: the phase ends when its zones stay empty this long after minimum green. */
  readonly passage: number;
  readonly amber: number;
  readonly allRed: number;
}

/** Settings used in this project's experiments (my choice, inside the ranges NCHRP 812 discusses). */
export const ACTUATED_DEFAULT: ActuatedSettings = Object.freeze({
  minGreen: 5,
  maxGreen: 40,
  passage: 2,
  amber: 3,
  allRed: 2,
});

/** Occupancy of each signal group's detection zone, supplied by the simulation. */
export type PresenceSensor = (group: number) => boolean;

export type PhaseEnd = "gap-out" | "max-out";

export class ActuatedController implements SignalController {
  readonly id: string;
  readonly kind = "actuated" as const;
  readonly phases: readonly Phase[];
  readonly settings: ActuatedSettings;
  private readonly sense: PresenceSensor;
  private readonly states: SignalState[];
  currentPhase = 0;
  interval: "green" | "amber" | "allred" = "green";
  private intervalStart = 0;
  private lastOccupied = 0;
  private maxTimerStart = Number.NaN;
  private now = 0;
  /** How phases ended, for measurement. */
  readonly ends: Record<PhaseEnd, number> = { "gap-out": 0, "max-out": 0 };

  constructor(id: string, phases: readonly Phase[], settings: ActuatedSettings, sense: PresenceSensor) {
    validatePhases(id, phases);
    if (!(settings.minGreen > 0 && settings.maxGreen >= settings.minGreen)) throw new RangeError(`controller ${id}: need 0 < minGreen <= maxGreen`);
    if (!(settings.passage >= 0 && settings.amber >= 0 && settings.allRed >= 0)) throw new RangeError(`controller ${id}: passage, amber and all-red must be >= 0`);
    this.id = id;
    this.phases = phases;
    this.settings = settings;
    this.sense = sense;
    this.states = new Array<SignalState>(groupCount(phases)).fill("red");
    this.applyStates();
  }

  get intervalElapsed(): number {
    return this.now - this.intervalStart;
  }

  private phaseHasCall(i: number): boolean {
    for (const g of (this.phases[i] as Phase).groups) if (this.sense(g)) return true;
    return false;
  }

  private applyStates(): void {
    this.states.fill("red");
    const state: SignalState = this.interval === "green" ? "green" : this.interval === "amber" ? "amber" : "red";
    for (const g of (this.phases[this.currentPhase] as Phase).groups) this.states[g] = state;
  }

  /** Next phase in sequence that has a call; the next phase in sequence if none has. */
  private nextPhase(): number {
    const n = this.phases.length;
    for (let k = 1; k <= n; k++) {
      const i = (this.currentPhase + k) % n;
      if (i !== this.currentPhase && this.phaseHasCall(i)) return i;
    }
    return (this.currentPhase + 1) % n;
  }

  update(time: number): void {
    this.now = time;
    const s = this.settings;
    const elapsed = time - this.intervalStart;
    if (this.interval === "green") {
      if (this.phaseHasCall(this.currentPhase)) this.lastOccupied = time;
      let conflictingCall = false;
      for (let i = 0; i < this.phases.length; i++) if (i !== this.currentPhase && this.phaseHasCall(i)) conflictingCall = true;
      if (conflictingCall && Number.isNaN(this.maxTimerStart)) this.maxTimerStart = time;
      if (conflictingCall && elapsed >= s.minGreen) {
        const gapOut = time - this.lastOccupied >= s.passage;
        const maxOut = time - this.maxTimerStart >= s.maxGreen;
        if (gapOut || maxOut) {
          this.ends[gapOut ? "gap-out" : "max-out"] += 1;
          this.interval = "amber";
          this.intervalStart = time;
        }
      }
      // With no conflicting call the phase rests in green.
    } else if (this.interval === "amber") {
      if (elapsed >= s.amber) {
        this.interval = "allred";
        this.intervalStart = time;
      }
    } else if (elapsed >= s.allRed) {
      this.currentPhase = this.nextPhase();
      this.interval = "green";
      this.intervalStart = time;
      this.lastOccupied = time;
      this.maxTimerStart = Number.NaN;
    }
    this.applyStates();
  }

  state(group: number): SignalState {
    return this.states[group] ?? "red";
  }
}

export interface WebsterPlan {
  readonly cycle: number;
  readonly greens: number[];
  readonly lostTime: number;
  /** Sum of critical flow ratios Y. */
  readonly flowRatioSum: number;
  /** True when Y >= 0.95 and the cycle was capped. */
  readonly oversaturated: boolean;
}

/**
 * Webster's optimum cycle C0 = (1.5 L + 5) / (1 - Y) and greens proportional to the flow ratios
 * y_i = q_i / s, clamped to [minCycle, maxCycle]. Flows in vehicles/h, saturation flow in vehicles/h.
 */
export function webster(
  criticalFlows: readonly number[],
  saturationFlow: number,
  lostTime: number,
  limits: { minCycle?: number; maxCycle?: number; minGreen?: number } = {},
): WebsterPlan {
  const minCycle = limits.minCycle ?? 30;
  const maxCycle = limits.maxCycle ?? 120;
  const minGreen = limits.minGreen ?? 5;
  if (!(saturationFlow > 0)) throw new RangeError("saturation flow must be > 0");
  const ys = criticalFlows.map((q) => Math.max(0, q) / saturationFlow);
  const Y = ys.reduce((a, b) => a + b, 0);
  const oversaturated = Y >= 0.95;
  let cycle = oversaturated ? maxCycle : (1.5 * lostTime + 5) / (1 - Y);
  cycle = Math.min(maxCycle, Math.max(minCycle, cycle));
  const effective = cycle - lostTime;
  const greens = ys.map((y) => (Y > 0 ? Math.max(minGreen, (effective * y) / Y) : Math.max(minGreen, effective / ys.length)));
  return { cycle, greens, lostTime, flowRatioSum: Y, oversaturated };
}
