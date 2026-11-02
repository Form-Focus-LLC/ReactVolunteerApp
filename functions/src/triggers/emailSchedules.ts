import { observedTask } from '../lib/operationalError';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { runtimeConfig } from '../generatedConfig';
import { runtimeIdentity } from '../lib/runtimeIdentity';
import { newsletterConfigured, newsletterSecrets } from '../lib/brevoCampaigns';
import { emailSchedules, processEmailSchedule, refreshEventSchedule, scheduleTestingAvailable } from '../lib/emailSchedules';

export const dispatchScheduledEmails = onSchedule({
  schedule: 'every 5 minutes', timeZone: 'America/Chicago', region: runtimeConfig.region,
  serviceAccount: runtimeIdentity.notify, secrets: newsletterSecrets, timeoutSeconds: 300,
  retryCount: 0, maxInstances: 1,
}, observedTask('dispatchScheduledEmails', 'functions/src/triggers/emailSchedules.ts', async () => {
  if (!scheduleTestingAvailable() || !newsletterConfigured()) return;
  const due = await emailSchedules().where('dueAt', '<=', new Date().toISOString()).limit(10).get();
  // Parallelism bounded to two; each provider call has its own 15-second limit.
  for (let i = 0; i < due.docs.length; i += 2) {
    await Promise.all(due.docs.slice(i, i + 2).map(doc => processEmailSchedule(doc.ref)));
  }
}));

export const syncEventEmailSchedules = onDocumentWritten({
  document: 'events/{eventId}', region: runtimeConfig.region,
  serviceAccount: runtimeIdentity.notify, timeoutSeconds: 300, retry: true,
}, observedTask('syncEventEmailSchedules', 'functions/src/triggers/emailSchedules.ts', async event => {
  if (!scheduleTestingAvailable()) return;
  let after: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  do {
    let query = emailSchedules().where('eventId', '==', event.params.eventId).orderBy('__name__').limit(100);
    if (after) query = query.startAfter(after);
    const page = await query.get();
    for (const doc of page.docs) await refreshEventSchedule(doc.ref);
    after = page.size === 100 ? page.docs.at(-1) : undefined;
  } while (after);
}));
