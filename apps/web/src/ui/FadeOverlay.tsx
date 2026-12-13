import { fadeOut } from '../nav/navigator';

export function FadeOverlay() {
  return <div class={`fade${fadeOut.value ? ' on' : ''}`} aria-hidden="true" data-testid="fade" />;
}
