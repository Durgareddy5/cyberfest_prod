// GET /api/me: who is signed in, and where they belong.
// The browser sends its Firebase ID token (from Google sign-in). The server verifies it and decides the role:
//   admin -> the email is in ADMIN_EMAILS (team: true when the organiser is also on a registered team)
//   team  -> the email is on a registered team (payment submitted)
//   draft -> the person is a leader with an unfinished, unpaid registration
//   none  -> signed in, but not an organiser and not on any team
// The role is decided here only. The browser never says who is an admin.
import { adminEmails, database, json, logError, verifiedUser } from './_firebase.js';
import { configRef, draftRef, memberRef, publicPayment } from './_team.js';

async function handle(request) {
  if (request.method !== 'GET') return json(405, { error: 'Method not allowed.' });
  try {
    const user = await verifiedUser(request);
    if (!user) return json(401, { error: 'Your sign-in has expired. Please sign in again.' });
    const base = { email: user.email, name: user.name };
    const db = database();
    if (adminEmails().has(user.email)) {
      // An organiser can also be on a team; the login page then lets them choose which page to open.
      const member = await memberRef(db, user.email).get();
      return json(200, { ...base, role: 'admin', team: member.exists && member.data().status === 'registered' });
    }

    const [member, draft, config] = await db.getAll(memberRef(db, user.email), draftRef(db, user.uid), configRef(db));
    if (member.exists && member.data().status === 'registered') return json(200, { ...base, role: 'team' });
    if (draft.exists && publicPayment(config.data()).open) return json(200, { ...base, role: 'draft' });
    return json(200, { ...base, role: 'none' });
  } catch (error) {
    logError('me', error);
    return json(503, { error: 'The login service is temporarily unavailable. Please try again.' });
  }
}

export { handle as GET, handle };
