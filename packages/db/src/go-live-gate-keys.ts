import type { GoLiveGateItem } from '@carebridge/domain';

/** Domain gate item ('baa-hosting') -> database enum value ('BAA_HOSTING'). */
export function goLiveGateItemKey(item: GoLiveGateItem): string {
  return item.toUpperCase().replaceAll('-', '_');
}
