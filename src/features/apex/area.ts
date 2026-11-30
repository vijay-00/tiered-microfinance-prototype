import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { districtShape, regionInfo, regionOf, type Area } from '@/lib/tnmap';

/**
 * The area picked on the federation's map, kept in the address
 * (?region=Thanjavur&district=Thanjavur&society=soc_2), so a refresh, a
 * shared link and the Back button all keep it. A district always carries its
 * region. Anything else in the address is left alone.
 */
export function useArea(): [Area, (next: Area) => void] {
  const [params, setParams] = useSearchParams();
  const asked = params.get('district') ?? undefined;
  const societyId = params.get('society') ?? undefined;
  const district = districtShape(asked) ? asked : undefined;
  const region = regionOf(district) ?? (regionInfo(params.get('region') ?? undefined)?.name);
  const area = useMemo<Area>(
    () => ({ ...(region ? { region } : {}), ...(district ? { district } : {}), ...(societyId ? { societyId } : {}) }),
    [region, district, societyId],
  );
  const setArea = useCallback(
    (next: Area) =>
      setParams((was) => {
        const p = new URLSearchParams(was);
        const region = next.region ?? regionOf(next.district);
        if (region) p.set('region', region);
        else p.delete('region');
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
export const areaKey = (area: Area) => `${area.region ?? '*'}/${area.district ?? '*'}/${area.societyId ?? '*'}`;
