import { afterEach, describe, expect, it, vi } from "vitest";
import { BehaviorSubject, Subject } from "rxjs";
import { type Action, type Route } from "../src/domain";
import { gatedBy, routeStep$, spawn$ } from "../src/streams";

const dispatchKey = (target: EventTarget, code: string) => {
    const event = Object.assign(new Event("keydown"), { code, repeat: false });
    target.dispatchEvent(event);
};

describe("gatedBy", () => {
    it("drops source events while closed and resumes without buffering", () => {
        const gate$ = new BehaviorSubject(true);
        const source$ = new Subject<number>();
        const seen: number[] = [];
        source$.pipe(gatedBy(gate$)).subscribe(value => seen.push(value));

        source$.next(1);
        gate$.next(false);
        source$.next(2);
        source$.next(3);
        gate$.next(true);
        source$.next(4);

        expect(seen).toEqual([1, 4]);
    });

    it("does not require timers or DOM to test the pause primitive", () => {
        const gate$ = new BehaviorSubject(false);
        const source$ = new Subject<string>();
        const listener = vi.fn();
        source$.pipe(gatedBy(gate$)).subscribe(listener);
        source$.next("hidden");
        expect(listener).not.toHaveBeenCalled();
    });
});

describe("pause determinism", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("does not mutate selected$ via routeStep$ while paused", () => {
        const doc = new EventTarget() as unknown as Document;
        const selected$ = new BehaviorSubject<Route>(0);
        const gate$ = new BehaviorSubject(true);
        const actions: Action[] = [];

        const sub = routeStep$(doc, selected$, gate$).subscribe(action => actions.push(action));

        dispatchKey(doc, "ArrowDown");
        expect(selected$.value).toBe(1);

        gate$.next(false);
        dispatchKey(doc, "ArrowDown");
        dispatchKey(doc, "ArrowUp");
        expect(selected$.value).toBe(1);

        gate$.next(true);
        dispatchKey(doc, "ArrowDown");
        expect(selected$.value).toBe(2);
        expect(actions).toEqual([
            { type: "select-route", route: 1 },
            { type: "select-route", route: 2 },
        ]);

        sub.unsubscribe();
    });

    it("preserves PRNG spawn sequence across pauses", () => {
        vi.useFakeTimers();
        const seed = 0x51f15e;

        const continuousGate$ = new BehaviorSubject(true);
        const continuousRoutes: Route[] = [];
        const subA = spawn$(seed, continuousGate$).subscribe(action => {
            if (action.type === "spawn") continuousRoutes.push(action.route);
        });
        vi.advanceTimersByTime(10000);
        subA.unsubscribe();

        expect(continuousRoutes.length).toBeGreaterThanOrEqual(4);

        const pausedGate$ = new BehaviorSubject(true);
        const pausedRoutes: Route[] = [];
        const subB = spawn$(seed, pausedGate$).subscribe(action => {
            if (action.type === "spawn") pausedRoutes.push(action.route);
        });

        vi.advanceTimersByTime(1500);
        pausedGate$.next(false);
        vi.advanceTimersByTime(20000);
        const countWhilePaused = pausedRoutes.length;
        pausedGate$.next(true);
        vi.advanceTimersByTime(8500);
        subB.unsubscribe();

        expect(pausedRoutes.length).toBeGreaterThan(countWhilePaused);
        expect(pausedRoutes.slice(0, 4)).toEqual(continuousRoutes.slice(0, 4));
    });
});
