import { Button } from '../components/Button';
import { EmptyState } from '../components/States';

/** Placeholder until step 3 (detail pages). */
export function ItemScreen({ itemId }: { itemId: string }) {
  return (
    <EmptyState title="Details arrive in the next step">
      <p className="muted">Item {itemId}</p>
      <Button onClick={() => window.history.back()} data-autofocus>
        Back
      </Button>
    </EmptyState>
  );
}
