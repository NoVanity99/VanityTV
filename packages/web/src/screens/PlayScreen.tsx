import { Button } from '../components/Button';
import { EmptyState } from '../components/States';

/** Placeholder until step 4 (video player). */
export function PlayScreen({ itemId }: { itemId: string }) {
  return (
    <EmptyState title="The player arrives in the next step">
      <p className="muted">Item {itemId}</p>
      <Button onClick={() => window.history.back()} data-autofocus>
        Back
      </Button>
    </EmptyState>
  );
}
