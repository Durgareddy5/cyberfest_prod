const scheduleDays = [
  [
    ["8:30–10:00 AM", "Registration and welcome kits", "Near Statue", "General"],
    ["9:30–10:00 AM", "Guest reception and move to Assembly Hall", "Near Statue / Assembly Hall", "General"],
    ["10:00–10:05 AM", "Inauguration and lamp lighting", "Assembly Hall", "General"],
    ["10:05–10:15 AM", "DDC President’s welcome address", "Assembly Hall", "General"],
    ["10:15–10:25 AM", "Faculty opening remarks", "Assembly Hall", "General"],
    ["10:25–10:45 AM", "Chief Guest keynote", "Assembly Hall", "General"],
    ["10:45–10:55 AM", "Event overview and sponsor acknowledgements", "Assembly Hall", "General"],
    ["10:55–11:00 AM", "Vote of thanks", "Assembly Hall", "General"],
    ["11:00–11:15 AM", "Tea break and move to panel and workshop venues", "Assembly Hall / Workshop venues", "General"],
    ["11:15–11:30 AM", "Panel seating, panelists arrive, mic and AV check", "Assembly Hall", "Panel Discussion"],
    ["11:15–11:30 AM", "Workshop setup, system checks and attendance", "SMS Block / N Block / TPO Labs / IT Labs", "Workshops"],
    ["11:30–11:40 AM", "Moderator introduces the panel · Topic to be announced", "Assembly Hall", "Panel Discussion"],
    ["11:30 AM–12:45 PM", "Hands-on workshops · Topics to be announced", "SMS Block / N Block / TPO Labs / IT Labs", "Workshops"],
    ["11:40 AM–12:30 PM", "Expert panel discussion", "Assembly Hall", "Panel Discussion"],
    ["12:30–12:50 PM", "Panel audience Q&A", "Assembly Hall", "Panel Discussion"],
    ["12:45–1:00 PM", "Workshop Q&A and wrap-up", "SMS Block / N Block / TPO Labs / IT Labs", "Workshops"],
    ["12:50–1:00 PM", "Felicitation of panelists and closing", "Assembly Hall", "Panel Discussion"],
    ["1:00–2:30 PM", "Lunch", "Dining Area", "General"],
    ["2:30–2:40 PM", "Team assembly, icebreakers and networking", "IT Labs & TPO Labs", "Hackathon / CTF"],
    ["2:40–2:50 PM", "Hackathon and CTF rules briefings", "IT Labs & TPO Labs", "Hackathon / CTF"],
    ["2:50–2:55 PM", "Questions and clarifications", "IT Labs & TPO Labs", "Hackathon / CTF"],
    ["3:00–3:20 PM", "Move to track venues and set up", "IT Labs & TPO Labs", "Hackathon / CTF"],
    ["3:20–3:30 PM", "Final system, Wi-Fi and portal checks", "IT Labs & TPO Labs", "Hackathon / CTF"],
    ["3:30 PM", "Hackathon and CTF begin", "IT Labs & TPO Labs", "Hackathon / CTF"],
    ["3:30 PM–Overnight", "Hackathon development and prototyping", "IT Labs", "Hackathon"],
    ["3:30 PM–Overnight", "CTF challenges", "TPO Labs", "CTF"],
    ["5:00–6:00 PM", "First mentor guidance round", "IT Labs", "Hackathon"],
    ["7:30–9:00 PM", "Dinner", "Dining Area", "General"],
    ["9:00 PM–Midnight", "Icebreakers, quizzes and downtime", "Respective venues", "General"]
  ],
  [
    ["Midnight–6:00 AM", "Overnight development and CTF continue", "IT Labs & TPO Labs", "Hackathon / CTF"],
    ["6:00–8:00 AM", "Mentor check-ins and CTF scoreboard update", "IT Labs & TPO Labs", "Hackathon / CTF"],
    ["8:00–9:00 AM", "Final push · 15-minute warning at 8:45 AM", "IT Labs & TPO Labs", "Hackathon / CTF"],
    ["By 9:00 AM", "Final Hackathon submissions and CTF score verification", "IT Labs & TPO Labs", "Hackathon / CTF"],
    ["9:00–10:00 AM", "Breakfast and parallel judges’ briefing", "Dining Area", "General"],
    ["10:00–10:15 AM", "Judges’ briefing and demo schedule", "IT Labs / Assembly Hall", "Judging"],
    ["10:15–11:45 AM", "Judging phase 1 · Demos, pitches and CTF verification", "IT Labs & TPO Labs", "Hackathon / CTF"],
    ["11:45 AM–12:00 PM", "Finalists announced", "IT Labs & TPO Labs", "Judging"],
    ["12:00–12:50 PM", "Judging phase 2 · Finalist presentations and jury review", "Assembly Hall", "Judging"],
    ["12:50–1:00 PM", "Jury deliberation", "Assembly Hall", "Judging"],
    ["1:00–2:00 PM", "Lunch and final score compilation", "Dining Area", "General"],
    ["2:00–2:10 PM", "Guests and participants seated", "Assembly Hall", "General"],
    ["2:10–2:20 PM", "Valedictory ceremony and event report", "Assembly Hall", "General"],
    ["2:20–2:35 PM", "Special mentions and sponsor acknowledgements", "Assembly Hall", "General"],
    ["2:35–3:10 PM", "Prize distribution and certificates", "Assembly Hall", "General"],
    ["3:10–3:25 PM", "Closing address", "Assembly Hall", "General"],
    ["3:25–3:30 PM", "Vote of thanks", "Assembly Hall", "General"],
    ["3:30–4:00 PM", "Networking and event closure", "Assembly Hall / Open Area", "General"]
  ]
];
// Sections owns the shared scroll driver. Notify it when the visible day or rows change.
class Component extends DCLogic {
  state = { day: 1, openSlot: null };

  componentDidUpdate(_, previousState) {
    if (previousState.day !== this.state.day || previousState.openSlot !== this.state.openSlot) {
      this.props.onLayoutChange();
    }
  }

  renderVals() {
    const scheduleDay = this.state.day;
    const firstDay = scheduleDay === 1;
    const compactSchedule = this.props.compact;
    const pickScheduleDay = (day) => this.setState({ day, openSlot: null });
    const scheduleTabKey = (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const day = event.key === 'Home' ? 1 : event.key === 'End' ? 2 : 3 - scheduleDay;
      pickScheduleDay(day);
      const tab = event.currentTarget.parentElement.querySelector('#schedule-tab-' + day);
      if (tab) tab.focus();
    };
    const slots = scheduleDays[scheduleDay - 1].map(([time, title, venue, track], i) => {
      const pid = 'sched-d' + scheduleDay + '-m' + (i + 1);
      const open = this.state.openSlot === pid;
      return {
        k: String(i + 1).padStart(2, '0'), time, title, venue, track, pid,
        open: String(open), hid: String(!open), rows: open ? '1fr' : '0fr', rot: open ? 45 : 0,
        toggle: () => this.setState({ openSlot: open ? null : pid }),
      };
    });
    // Schedule title: split-flap cells. Each letter tumbles through two dim digits and lands on itself.
    const FLAP = ['20', '07', '19', '42', '81', '36', '05', '27'];
    const schedLetters = 'Schedule'.split('').map((ch, i) => ({ ch: ch, a: FLAP[i][0], b: FLAP[i][1], d: (0.03 + i * 0.03).toFixed(3) }));
    return {
      schedLetters,
      slots, scheduleTabKey, pickDay1: () => pickScheduleDay(1), pickDay2: () => pickScheduleDay(2),
      sch: {
        indent: compactSchedule ? 25 : 48,
        cols: compactSchedule ? 'minmax(62px, .65fr) minmax(0, 1.45fr) 36px' : '145px minmax(0, 1fr) 36px',
        gap: compactSchedule ? 10 : 20, title: compactSchedule ? 18 : 24,
        detailPad: compactSchedule ? 0 : 165,
      },
      day: {
        one: String(firstDay), two: String(!firstDay),
        oneTab: firstDay ? 0 : -1, twoTab: firstDay ? -1 : 0,
        oneBg: firstDay ? '#ECEFF3' : 'transparent', oneColor: firstDay ? '#060709' : '#B9C1CC',
        twoBg: firstDay ? 'transparent' : '#ECEFF3', twoColor: firstDay ? '#B9C1CC' : '#060709',
        date: firstDay ? 'Friday, 29 January 2027' : 'Saturday, 30 January 2027',
        tabId: 'schedule-tab-' + scheduleDay,
      },
    };
  }
}
