import { useInfiniteQuery } from '@tanstack/react-query';
import type { Page } from './operations';

/** A cursor-paginated list, flattened into one array. */
export function usePages<T>(
  queryKey: unknown[],
  fetchPage: (after: string | null) => Promise<Page<T>>,
) {
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.pageInfo.hasNextPage ? last.pageInfo.endCursor : undefined),
  });
  return { ...query, items: query.data?.pages.flatMap((page) => page.nodes) ?? [] };
}
