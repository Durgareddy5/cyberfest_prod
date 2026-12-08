export const tracks = Object.freeze({
  ctf: { name: 'Capture The Flag', min: 1, max: 3 },
  hackathon: { name: 'Hackathon', min: 3, max: 5 },
});
export const feePerMember = 500;
export const paymentUtrLength = 12;
export const paymentUtrError = 'Enter the 12-digit UTR ID from your payment app.';
// The browser converts the payment screenshot to a JPG of at most this size before sending it.
export const paymentScreenshotMaxBytes = 600 * 1024;
export const paymentScreenshotError = 'Add a screenshot of your payment.';
export const teamNameMinimum = 3;
export const degrees = ['B.Tech', 'B.E.', 'B.Sc.', 'BCA', 'B.Com', 'BBA', 'B.A.', 'M.Tech', 'M.E.', 'M.Sc.', 'MCA', 'MBA', 'M.A.', 'Diploma', 'Ph.D.', 'Other'];
export const years = ['1', '2', '3', '4', '5', '6+'];

const clean = (value) => typeof value === 'string' ? value.trim() : '';
const memberFields = ['name', 'email', 'phone', 'institution', 'year', 'degree', 'degreeOther', 'department'];

export function isPaymentUtr(value) {
  return typeof value === 'string' && value.length === paymentUtrLength && /^[0-9]+$/.test(value);
}

const memberLabel = (index) => `Member ${String(index + 1).padStart(2, '0')}${index === 0 ? ' (team lead)' : ''}`;
const listOf = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

// Hackathon: every member, the team lead included, needs their own phone number within the team.
// Only valid 10-digit numbers are compared; a number with a format error keeps that error instead.
function duplicatePhones(members, errors) {
  const byPhone = new Map();
  members.forEach((member, index) => {
    if (errors[`member-${index}-phone`] || !/^[0-9]{10}$/.test(member.phone)) return;
    byPhone.set(member.phone, [...(byPhone.get(member.phone) || []), index]);
  });
  for (const indexes of byPhone.values()) {
    if (indexes.length < 2) continue;
    for (const index of indexes) {
      const others = indexes.filter((other) => other !== index).map(memberLabel);
      errors[`member-${index}-phone`] = `${listOf(others)} ${others.length === 1 ? 'also uses' : 'also use'} this number. Each member needs a different phone number.`;
    }
  }
}

export function validateRegistration(input = {}) {
  const { track, teamSize } = input;
  const teamName = clean(input.teamName);
  const members = Array.isArray(input.members) ? input.members : [];
  const errors = {};
  const limits = Object.hasOwn(tracks, track) ? tracks[track] : null;
  if (!limits) errors.track = 'Choose CTF or Hackathon.';
  if (!limits || !Number.isInteger(teamSize) || teamSize < limits.min || teamSize > limits.max || teamSize !== members.length) {
    errors.teamSize = limits ? `Enter ${limits.min}–${limits.max} team members.` : 'Choose a track first.';
  }
  if (teamName.length < teamNameMinimum || teamName.length > 80) errors.teamName = `Use ${teamNameMinimum}–80 characters for the team name.`;

  const seen = new Set();
  const normalized = members.slice(0, 5).map((raw, index) => {
    const member = Object.fromEntries(memberFields.map((name) => [name, clean(raw?.[name])]));
    const invalid = (name, message) => { errors[`member-${index}-${name}`] = message; };
    for (const field of ['name', 'institution', 'department']) {
      if (member[field].length < 2 || member[field].length > 120) invalid(field, 'Enter 2–120 characters.');
    }
    member.email = member.email.toLowerCase();
    if (member.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(member.email)) invalid('email', 'Enter a valid email address.');
    else if (seen.has(member.email)) invalid('email', 'This email is already used by a team member.');
    seen.add(member.email);
    if (!member.phone) invalid('phone', 'Enter a 10-digit phone number.');
    else if (!/^[0-9]+$/.test(member.phone)) invalid('phone', 'Use digits only, without the country code, spaces or dashes.');
    else if (member.phone.length !== 10) invalid('phone', `You entered ${member.phone.length} digit${member.phone.length === 1 ? '' : 's'}. Enter exactly 10.`);
    if (!years.includes(member.year)) invalid('year', 'Select a year of study.');
    if (!degrees.includes(member.degree)) invalid('degree', 'Select a degree type.');
    if (member.degree === 'Other') {
      if (member.degreeOther.length < 2 || member.degreeOther.length > 80) invalid('degreeOther', 'Enter your degree (2–80 characters).');
    } else member.degreeOther = '';
    return member;
  });
  if (track === 'hackathon') duplicatePhones(normalized, errors);
  return { errors, value: { track, teamSize, teamName, members: normalized } };
}