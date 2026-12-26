// Fictional teams and players, so the demo never puts made-up numbers next to real people's names.
export function demoMatch(overs) {
  return {
    _id: 'demo',
    title: 'Indigo Tigers vs Coastal Kings',
    venue: 'Krikbuzz Oval, Mumbai',
    overs,
    teams: [
      {
        name: 'Indigo Tigers',
        short: 'TIG',
        players: ['Arjun Rao', 'Vikram Iyer', 'Rohan Mehta', 'Karthik Nair', 'Siddharth Das', 'Aditya Kulkarni',
          'Manish Pillai', 'Harsh Vora', 'Imran Sheikh', 'Deepak Yadav', 'Nikhil Bose'],
      },
      {
        name: 'Coastal Kings',
        short: 'KNG',
        players: ['Daniel Hart', 'Liam Cooper', 'Ethan Walsh', 'Marcus Reid', 'Josh Turner', 'Sam Fletcher',
          'Ryan Doyle', 'Tom Bennett', 'Owen Price', 'Jack Mills', 'Callum Shaw'],
      },
    ],
  };
}
