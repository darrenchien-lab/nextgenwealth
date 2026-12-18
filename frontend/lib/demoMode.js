// On the public demo site, NEXT_PUBLIC_DEMO_MODE=1 is set. Sign-up and password
// reset are then hidden (the server has no email set up), and the login page
// shows the demo account instead. Anywhere else it is off and nothing changes.
export const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === '1'

export const DEMO_ACCOUNT = { email: 'demo@example.com', password: 'DemoPass123!' }
