type CloudHydratedListener = () => void;

const listeners = new Set<CloudHydratedListener>();

export function emitCloudHydrated(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore individual subscriber errors
    }
  });
}

export function onCloudHydrated(listener: CloudHydratedListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
