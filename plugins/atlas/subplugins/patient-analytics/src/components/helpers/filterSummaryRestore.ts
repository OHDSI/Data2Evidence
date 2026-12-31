export type SummaryOwner = { bmkId?: string | null } | null

interface LeaveState {
  owner: SummaryOwner
  active: SummaryOwner
  loadedFilters: string | null
  currentFilters: string
}

export const isSameExploration = (owner: SummaryOwner, active: SummaryOwner): boolean =>
  owner === active || Boolean(owner?.bmkId && owner.bmkId === active?.bmkId)

export const shouldRestoreOnLeave = ({ owner, active, loadedFilters, currentFilters }: LeaveState): boolean =>
  owner !== null && isSameExploration(owner, active) && (loadedFilters === null || loadedFilters === currentFilters)
