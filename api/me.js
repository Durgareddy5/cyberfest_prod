// GET /api/me: who is signed in, and where they belong.
// The browser sends its Firebase ID token (from Google sign-in). The server verifies it and decides the role:
//   admin -> the email is in ADMIN_EMAILS
//   team  -> the email is a member of at least one registered team
//   none  -> signed in, but not an organiser and not on any team
// The role is decided here only. The browser never says who is an admin.
import { adminEmails, auth, database, json, logError } from './_firebase.js';

const trackNames = { ctf: 'Capture The Flag', hackathon: 'Hackathon' };

export async function verifiedUser(request) {
  const header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  try {
    const decoded = await auth().verifyIdToken(token);
    // Google accounts are always verified; anything else is refused.
    if (!decoded.email || decoded.email_verified !== true) return null;
    return { uid: decoded.uid, email: decoded.email.toLowerCase(), name: typeof decoded.name === 'string' ? decoded.name.slice(0, 120) : '' };
  } catch (error) {
    if (error?.config) throw error;
    return null;
  }
}

async function handle(request) {
  if (request.method !== 'GET') return json(405, { error: 'Method not allowed.' });
  try {
    const user = await verifiedUser(request);
    if (!user) return json(401, { error: 'Your sign-in has expired. Please sign in again.' });
    const base = { email: user.email, name: user.name };
    if (adminEmails().has(user.email)) return json(200, { ...base, role: 'admin' });

    const found = await database().collection('registrations')
      .where('memberEmails', 'array-contains', user.email).limit(5).get();
    const teams = found.docs.map((doc) => {
      const team = doc.data();
      return {
        reference: team.reference,
        teamName: team.teamName,
        track: trackNames[team.track] || team.track,
        status: team.status,
        leader: team.members?.[0]?.email === user.email,
      };
    });
    return json(200, { ...base, role: teams.length ? 'team' : 'none', teams });
  } catch (error) {
    logError('me', error);
    return json(503, { error: 'The login service is temporarily unavailable. Please try again.' });
  }
}

export { handle as GET, handle };
