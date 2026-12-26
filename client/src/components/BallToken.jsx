import { tokenFor } from '../cricket.js';

export default function BallToken({ ball, size = 'md' }) {
  const token = tokenFor(ball);
  return (
    <span className={`token token-${token.kind} token-${size}`} role="img" aria-label={token.label}>
      {token.text}
    </span>
  );
}
