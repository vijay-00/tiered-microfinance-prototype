import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { districtShape, type Area } from '@/lib/tnmap';

/**
 * The area picked on the federation's map, kept in the address
 * (?district=Chennai&society=soc_1), so a refresh, a shared link and the
 * Back button all keep it. Anything else in the address is left alone.
 */
export function useArea(): [Area, (next: Area) => void] {
  const [params, setParams] = useSearchParams();
  const district = params.get('district') ?? undefined;
  const societyId = params.get('society') ?? undefined;
  const area = useMemo<Area>(
    () => (districtShape(district) ? { district, societyId } : societyId ? { societyId } : {}),
    [district, societyId],
  );
  const setArea = useCallback(
    (next: Area) =>
      setParams((was) => {
        const p = new URLSearchParams(was);
        if (next.district) p.set('district', next.district);
        else p.delete('district');
        if (next.societyId) p.set('society', next.societyId);
        else p.delete('society');
        return p;
      }),
    [setParams],
  );
  return [area, setArea];
}

/** A key for queries that depend on the area. */
export const areaKey = (area: Area) => `${area.district ?? '*'}/${area.societyId ?? '*'}`;
