import { useQuery } from '@tanstack/react-query';
import { petsService } from '../services/pets.service';
import { useSession } from './useSession';

export const PET_INVITES_QUERY_KEY = ['pet-invites'] as const;

/** The invitations waiting for an answer; empty for most people. */
export function usePetInvites() {
  const { isAuthenticated, isLoginPage } = useSession();
  return useQuery({
    queryKey: PET_INVITES_QUERY_KEY,
    queryFn: () => petsService.getInvites(),
    enabled: !isLoginPage && isAuthenticated === true,
    staleTime: 30_000,
  });
}
