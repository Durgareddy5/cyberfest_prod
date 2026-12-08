// Hackathon problem statements for teams, served by Vercel at /api/problems. Data model: api/_problems.js.
//
//   GET  /api/problems                   Released themes, places left per theme and the team's saved choice.
//                                        Only members of a confirmed Hackathon team get an answer with content.
//   POST /api/problems?operation=choose  { themeId, psId, revision, current }  The team leader saves the team's one choice.
//        revision: the theme's published revision the leader read. current: the choice the page showed ({ themeId, psId } or null).
//        Either one out of date -> 409, so a stale page never overwrites a newer choice or a changed statement.
import { database, json, jsonBody, logError, verifiedUser } from './_firebase.js';
import { choose, teamView } from './_problems.js';

async function handle(request) {
  try {
    const user = await verifiedUser(request);
    if (!user) return json(401, { error: 'Your sign-in has expired. Please sign in again.' });
    const db = database();
    const operation = new URL(request.url).searchParams.get('operation');
    if (request.method === 'GET' && !operation) {
      const [status, body] = await teamView(db, user);
      return json(status, body);
    }
    if (request.method === 'POST' && operation === 'choose') {
      const [body, refused] = await jsonBody(request, 2000);
      if (refused) return refused;
      const [status, result] = await choose(db, user, body);
      if (status !== 200) return json(status, result);
      // The choice is saved. Send the fresh page with it; if that read fails, the browser reloads it.
      try {
        const [viewStatus, view] = await teamView(db, user);
        return json(200, viewStatus === 200 ? { ...view, ...result } : result);
      } catch (error) {
        logError('problems view', error);
        return json(200, result);
      }
    }
    return json(request.method === 'GET' || request.method === 'POST' ? 404 : 405, { error: 'Unknown request.' });
  } catch (error) {
    logError('problems', error);
    return json(503, { error: 'Problem statements are temporarily unavailable. Please try again.' });
  }
}

export { handle as GET, handle as POST, handle };
