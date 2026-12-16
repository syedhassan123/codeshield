import { buildIdentityPhotoObjectKey, getStorageProvider } from "@/lib/storage";

export async function persistWithRollback(options: {
  put: () => Promise<void>;
  persist: () => Promise<void>;
  rollback: () => Promise<void>;
}) {
  await options.put();
  try {
    await options.persist();
  } catch (error) {
    await options.rollback();
    throw error;
  }
}

/** Store a private JPEG, then run persist. The object is deleted if persist throws. */
export async function persistIdentityPhoto(options: {
  jpeg: Buffer;
  persist: (storageKey: string) => Promise<void>;
}) {
  const storage = await getStorageProvider();
  const storageKey = buildIdentityPhotoObjectKey();
  await persistWithRollback({
    put: async () => {
      await storage.putObject({
        key: storageKey,
        body: options.jpeg,
        contentType: "image/jpeg",
      });
    },
    persist: () => options.persist(storageKey),
    rollback: () => storage.deleteObject(storageKey),
  });
  return { storageKey };
}
