// Project settings. Everything a team member may want to change lives here.

// Each member is ONE record: name, gender and 3D model are bound together,
// so a name can never end up on a character of the other group.
// Array order = order on stage from left to right (women group, then men group).
export const TEAM = [
  { id: 'f1', gender: 'female', name: 'Elmoujtaba Mariem', height: 1.69 },
  { id: 'f2', gender: 'female', name: 'Mariem Mohamed', height: 1.66 },
  { id: 'f3', gender: 'female', name: 'Meimoune Hourme', height: 1.70 },
  { id: 'f4', gender: 'female', name: 'Mohamed Hseine Fatimetou', height: 1.67 },
  { id: 'f5', gender: 'female', name: 'Zeinebou Mamoune', height: 1.68 },
  { id: 'm1', gender: 'male', name: 'Elweli Mohamedbabe Elweli', height: 1.81, leader: true },
  { id: 'm2', gender: 'male', name: 'Aziz Emih', height: 1.78 },
  { id: 'm3', gender: 'male', name: 'Ba Hamadi', height: 1.80 },
  { id: 'm4', gender: 'male', name: 'Bouna Abdellahi', height: 1.76 },
  { id: 'm5', gender: 'male', name: 'Med Mahmood Sid’elvally Sid’elvally', height: 1.79 },
];

export const modelUrl = (member) => `assets/models/${member.id}.glb`;

export const SONG = {
  // List of songs; "default" there is the one that starts the dance.
  manifest: 'assets/audio/tracks.json',
  // Nudge (seconds) if the moves feel early (+) or late (-). A song in
  // tracks.json may override it with its own "beatOffset".
  beatOffset: 0,
};
