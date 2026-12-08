// Synthetic measurement only, not a product limit or CI timing gate.
// Run: node scripts/benchmark-score-revisions.mjs
import { performance } from 'node:perf_hooks';
import { cpus, platform, release, arch, totalmem } from 'node:os';
import { scoreRevisionView, planRevisionResolution, applyRevisionResolution } from '../src/core/score-revisions.js';
import { reviseScoreEvent } from '../src/core/score-operations.js';

const syntheticEvents = (count, depth, handledFraction) => {
    const chains = depth ? Math.floor(count * 0.2 / depth) : 0, events = [];
    const root = i => ({ _synthetic: true, id: `synthetic-${i}`, classId: 'synthetic-class', targetType: 'student', targetId: `synthetic-${i % 32}`, kind: 'score', delta: 4, ts: i * 100 + 1, date: '2026-12-09', session: '其他', status: 'confirmed', recordedBy: 'teacher', reviewNote: '', xpv: 1, xpGroup: i % 4 + 1 });
    for (let i = 0; i < chains; i++) {
        let component = [root(i)], head = component[0];
        for (let j = 0; j < depth; j++) {
            const change = reviseScoreEvent(head, { delta: j % 2 ? 5 : 6, reason: '合成效能更正', now: head.ts + 1, date: head.date, session: '其他' }, component);
            component = component.filter(e => !change.originals.some(x => x.id === e.id)).concat(change.originals, change.added); head = change.added[0];
        }
        if (i < Math.floor(chains * handledFraction)) {
            // A stale leaf retained and explicitly handled against this component.
            const stale = { ...head, delta: head.delta - 1, correction: { ...head.correction, from: head.correction.from + 1 } };
            component = component.map(e => e.id === head.id ? stale : e);
            const marked = applyRevisionResolution(component, planRevisionResolution(component, 'synthetic-class'), head.ts + 1);
            component = component.map(e => marked.find(m => m.id === e.id) || e);
        }
        events.push(...component);
    }
    for (let i = chains; events.length < count; i++) events.push(root(i));
    return events;
};
const results = [];
for (const eventCount of [1000, 5000, 10000]) {
    for (const [scenario, depth, handledFraction] of [['plain', 0, 0], ['normal-depth2', 2, 0], ['handled-half-depth2', 2, 0.5], ['handled-half-depth10', 10, 0.5]]) {
        const events = syntheticEvents(eventCount, depth, handledFraction), times = [];
        for (let i = 0; i < 2; i++) scoreRevisionView(events);
        let view;
        for (let i = 0; i < 7; i++) { const start = performance.now(); view = scoreRevisionView(events); times.push(performance.now() - start); }
        const handled = events.filter(e => e.revisionResolution).length;
        if (view.issues.length || view.events.length !== events.length - handled) throw new Error('Synthetic benchmark fixtures must be coherently projected');
        const sorted = [...times].sort((a, b) => a - b);
        results.push({ scenario, eventCount: events.length, chainDepth: depth, corrections: events.filter(e => e.correction).length, handled, warmups: 2, samplesMs: times, p50Ms: sorted[3], p95Ms: sorted[6], maxMs: sorted[6] });
    }
}
console.log(JSON.stringify({ measuredAt: new Date().toISOString(), command: 'node scripts/benchmark-score-revisions.mjs', environment: { node: process.version, platform: platform(), release: release(), arch: arch(), cpu: cpus()[0]?.model, logicalCpus: cpus().length, memoryGiB: Math.round(totalmem() / 1024 ** 3) }, scope: 'scoreRevisionView only; excludes generation, full UI, totals/XP callers, IDB and synchronization; no algorithm change or performance threshold', maxMeasuredEvents: 10000, results }, null, 2));
