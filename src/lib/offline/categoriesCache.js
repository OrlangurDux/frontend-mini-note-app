import { createEntityCache } from './entityCache';
import { tx, reqToPromise } from './db';

export const CategoriesCache = createEntityCache('categories', { searchFields: ['name'] });

// Subcategory counterpart of notesCache.remapCategoryRefs: a parent
// category created offline gets remapped from its local:<uuid> id to a
// real server id once it syncs, and cached children have to follow.
export async function remapParentRefs(oldParentId, newParentId) {
  return tx(['categories'], 'readwrite', async (s) => {
    const all = await reqToPromise(s.categories.getAll());
    for (const c of all) {
      if (c.parent_id === oldParentId) {
        await reqToPromise(s.categories.put({ ...c, parent_id: newParentId }));
      }
    }
  });
}
