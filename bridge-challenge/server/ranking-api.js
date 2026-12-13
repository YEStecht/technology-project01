import { AccountError } from './class-accounts.js';
import { rankingIdentity } from './ranking-access.js';
import { createRankingStore } from './ranking-store.js';
import { TEST_YEAR } from './ranking-core.js';

import { submitRanking } from './ranking-submit.js';
export function createRankingApi(deps) {
  return async (input, authorization) => {
    if (!input || typeof input !== 'object' || Array.isArray(input) || input.schoolYear !== TEST_YEAR) throw new AccountError(400,'invalid-input');
    if (input.action === 'submit' && deps.enableSubmission !== true) throw new AccountError(400,'invalid-action');
    if (!['submit','highScores','hallOfFame','consent','artwork'].includes(input.action)) throw new AccountError(400,'invalid-action');
    const identity = await rankingIdentity(deps, authorization);
    const store = createRankingStore(deps.db, async tx => {
      const current = await rankingIdentity(deps, authorization, tx);
      if (current.uid !== identity.uid || current.classId !== identity.classId) throw new AccountError(403,'ranking-restricted');
    });
    if (input.action === 'submit') return submitRanking({db:deps.db,store,identity,input});
    if (input.action === 'artwork') return store.artwork(identity,input.missionId,input.artworkId);
    if (input.action === 'consent') {
      await store.setConsent(identity,input.missionId,input.expectedScore,input.consent);
      return {status:'ready'};
    }
    const result = await store.list(identity,input.missionId);
    if (input.action === 'highScores') return {status:result.entries.length?'ready':'empty',entries:result.entries,ownRecord:result.ownRecord};
    return {status:result.works.length?'ready':'empty',works:result.works,viewerApproved:!!result.ownRecord};
  };
}
