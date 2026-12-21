import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { Fragment, useState } from 'react';
import { authService, type AdminUser } from '../services/auth.service';
import { EditCredentialsForm } from '../components/EditCredentialsForm';
import { DevicesPanel } from '../components/DevicesPanel';
import { companyService, type CompanyWithDetails } from '../services/company.service';
import { restaurantService, type Restaurant } from '../services/restaurant.service';
import { useAuthStore } from '../store/auth.store';
import type { AdminRole } from '../store/auth.store';
import { getPhotoUrl } from '../utils/photoUrl';
import { buildAbsoluteUrl } from '../utils/subdomain';
import networkingLogoSrc from '../assets/networking-logo.png';

const formatError = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    const body = error.response?.data as { message?: unknown } | undefined;
    if (typeof body?.message === 'string') return body.message;
  }
  if (error instanceof Error) return error.message;
  return 'Something went wrong';
};

type Tab = 'companies' | 'users' | 'devices';

// The paid modules a restaurant can be entitled to. The switches are the billing
// record: turning one off blocks the matching roles at login and hides the
// product, so nothing is left half-accessible.
type ModuleKey = 'moduleBanquet' | 'moduleCatering' | 'moduleAddons';

const MODULES: { key: ModuleKey; label: string; hint: string }[] = [
  { key: 'moduleBanquet', label: 'Banquets', hint: 'Banquet staff roles + banquet.v-menu.uz/<slug>' },
  { key: 'moduleCatering', label: 'Food service site', hint: 'Public site at v-menu.uz/<slug> + Food Admin' },
  { key: 'moduleAddons', label: 'Additional services', hint: 'Reserved for the upcoming add-on product' },
];

// Roles whose restaurant affiliation is tracked via restaurantId, so the Chief
// Admin can set it AT CREATION and reassign it later. Owners derive theirs from
// ownership; chiefs, NFC makers, performers and hosts are platform-wide.
const RESTAURANT_AFFILIATED: AdminRole[] = [
  'ADMIN', 'CATERING_ADMIN', 'CATERING_EMPLOYEE', 'RESTAURANT_MANAGER', 'EMPLOYEE', 'KITCHEN',
  // A supervisor runs one restaurant's Small Banquets section and its kitchen
  // cooks for it; the server refuses to create either without a restaurant, so
  // the picker must appear.
  'SUPERVISOR', 'SMALL_KITCHEN', 'HOSTESS',
];

// Every role this page can give, in ONE list: the create form and the role menu
// beside each user were two lists, and the menu had lost three roles — a
// Supervisor, a Small Kitchen and a Food Employee each showed as something else.
const ASSIGNABLE_ROLES: [AdminRole, string][] = [
  ['COMPANY_OWNER', 'COMPANY OWNER (ALL RESTAURANTS)'],
  ['MANAGER', 'MANAGER'],
  ['OWNER', 'OWNER'],
  ['ADMIN', 'ADMIN'],
  ['SUPERVISOR', 'SUPERVISOR (SMALL BANQUETS)'],
  ['SMALL_KITCHEN', 'SMALL KITCHEN (SMALL BANQUETS)'],
  ['HOSTESS', 'HOSTESS (SMALL BANQUETS)'],
  ['CATERING_ADMIN', 'FOOD ADMIN'],
  ['CATERING_EMPLOYEE', 'FOOD EMPLOYEE'],
  ['RESTAURANT_MANAGER', 'RESTAURANT MANAGER'],
  ['EMPLOYEE', 'EMPLOYEE'],
  ['KITCHEN', 'KITCHEN'],
  ['NFC_MAKER', 'NFC MAKER'],
  ['PERFORMER', 'PERFORMER'],
  ['HOST', 'HOST'],
];

export const ChiefAdminPage = () => {
  const username = useAuthStore((s) => s.username);
  const logout = useAuthStore((s) => s.logout);
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('companies');

  const companiesQuery = useQuery<CompanyWithDetails[]>({
    queryKey: ['cad-companies'],
    queryFn: () => companyService.listAll(),
  });
  const usersQuery = useQuery<AdminUser[]>({
    queryKey: ['cad-users'],
    queryFn: () => authService.listUsers(),
  });
  // Flat list of every restaurant — the source of truth for the module switches,
  // and the only way restaurants with no company are reachable at all (the
  // company tree above cannot show them).
  const restaurantsQuery = useQuery<Restaurant[]>({
    queryKey: ['cad-restaurants'],
    queryFn: () => restaurantService.list(),
  });

  const companies: CompanyWithDetails[] = companiesQuery.data ?? [];
  const users: AdminUser[] = usersQuery.data ?? [];

  // ── Company actions ──────────────────────────────────────────────────────
  const deleteCompany = useMutation({
    mutationFn: (id: string) => companyService.deleteCompany(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['cad-companies'] }),
  });

  const deleteRestaurant = useMutation({
    mutationFn: (id: string) => restaurantService.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cad-companies'] });
      queryClient.invalidateQueries({ queryKey: ['cad-restaurants'] });
    },
  });

  // ── Module permissions ────────────────────────────────────────────────────
  const [moduleError, setModuleError] = useState<string | null>(null);
  const setModule = useMutation({
    mutationFn: ({ id, key, value }: { id: string; key: ModuleKey; value: boolean }) =>
      restaurantService.update(id, { [key]: value }),
    onSuccess: () => {
      setModuleError(null);
      queryClient.invalidateQueries({ queryKey: ['cad-restaurants'] });
    },
    onError: (e) => setModuleError(formatError(e)),
  });

  // ── Inline name editing (company + restaurant) ────────────────────────────
  const [editingCompanyId, setEditingCompanyId] = useState<string | null>(null);
  const [editingRestaurantId, setEditingRestaurantId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');

  const renameCompany = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => companyService.update(id, { name }),
    onSuccess: () => {
      setEditingCompanyId(null);
      queryClient.invalidateQueries({ queryKey: ['cad-companies'] });
    },
  });

  const renameRestaurant = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => restaurantService.update(id, { name }),
    onSuccess: () => {
      setEditingRestaurantId(null);
      queryClient.invalidateQueries({ queryKey: ['cad-companies'] });
      queryClient.invalidateQueries({ queryKey: ['cad-restaurants'] });
    },
  });

  // ── User actions ─────────────────────────────────────────────────────────
  const [uName, setUName] = useState('');
  const [uPwd, setUPwd] = useState('');
  const [uRole, setURole] = useState<AdminRole>('OWNER');
  const [uRestaurantId, setURestaurantId] = useState('');
  const [uError, setUError] = useState<string | null>(null);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);

  const createUser = useMutation({
    mutationFn: () => authService.createUserAsChief({
      username: uName.trim(),
      password: uPwd,
      role: uRole,
      // A restaurant manager is tied to a restaurant so events created there flow
      // into their expense ledger. Other roles get their restaurant elsewhere.
      restaurantId: RESTAURANT_AFFILIATED.includes(uRole) ? (uRestaurantId || null) : null,
    }),
    onSuccess: () => {
      setUName(''); setUPwd(''); setURole('OWNER'); setURestaurantId(''); setUError(null);
      queryClient.invalidateQueries({ queryKey: ['cad-users'] });
    },
    onError: (e) => setUError(formatError(e)),
  });

  const deleteUser = useMutation({
    mutationFn: (id: string) => authService.deleteUser(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['cad-users'] }),
  });

  const updateRole = useMutation({
    mutationFn: ({ id, role }: { id: string; role: AdminRole }) => authService.updateUserRole(id, role),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['cad-users'] }),
  });

  const updateUserRestaurant = useMutation({
    mutationFn: ({ id, restaurantId }: { id: string; restaurantId: string | null }) =>
      authService.updateUserRestaurant(id, restaurantId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['cad-users'] }),
  });


  const handleLogout = async () => {
    try { await authService.logout(); } catch {}
    logout();
    window.location.href = buildAbsoluteUrl('/login');
  };

  // Collect all restaurant IDs that belong to a company
  const assignedRestaurantIds = new Set(companies.flatMap((c) => c.restaurants.map((r) => r.id)));

  const restaurantsById = new Map((restaurantsQuery.data ?? []).map((r) => [r.id, r]));
  // Restaurants with no company never appear in the tree above, so they get
  // their own section — otherwise their modules could not be granted at all.
  const unassignedRestaurants = (restaurantsQuery.data ?? []).filter((r) => !assignedRestaurantIds.has(r.id));

  // Every restaurant (for the restaurant-manager assignment dropdown).
  const allRestaurants = companies.flatMap((c) =>
    c.restaurants.map((r) => ({ id: r.id, name: r.name || c.name, company: c.name }))
  );

  return (
    <div className="adm-bg" style={{ fontFamily: 'Inter, system-ui, sans-serif' }}>
      <header className="tablet-fade-in" style={{
        position: 'sticky', top: 0, zIndex: 30,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '14px 24px',
        background: 'rgba(var(--adm-bg-rgb),0.78)', backdropFilter: 'blur(18px)',
        borderBottom: '1px solid rgba(255,255,255,0.08)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{
            width: 44, height: 44, borderRadius: 12, overflow: 'hidden',
            border: '1px solid rgba(var(--adm-accent-rgb),0.35)',
            background: 'rgba(var(--adm-bg-rgb),0.5)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <img src={networkingLogoSrc} alt="Networking" style={{ width: 32, height: 32, objectFit: 'contain' }} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#f8fafc', letterSpacing: '-0.01em' }}>Chief Administrator</h1>
            <p style={{ margin: '2px 0 0', fontSize: 11, color: 'rgba(226,232,240,0.55)', display: 'flex', alignItems: 'center', gap: 6 }}>
              {username}
              <span className="adm-badge" style={{ background: 'rgba(220,38,38,0.18)', color: '#fca5a5', border: '1px solid rgba(220,38,38,0.3)' }}>
                CHIEF
              </span>
            </p>
          </div>
        </div>
        <button onClick={handleLogout} className="adm-btn-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
          Logout
        </button>
      </header>

      <nav style={{ display: 'flex', gap: 4, padding: '0 24px', borderBottom: '1px solid rgba(255,255,255,0.06)', background: 'rgba(var(--adm-bg-rgb),0.5)' }}>
        {(['companies', 'users', 'devices'] as Tab[]).map((tabKey) => (
          <button key={tabKey} onClick={() => setTab(tabKey)} style={{
            padding: '12px 20px', background: 'none', border: 'none',
            borderBottom: tab === tabKey ? '2px solid var(--adm-accent)' : '2px solid transparent',
            color: tab === tabKey ? 'var(--adm-accent)' : 'rgba(226,232,240,0.6)', cursor: 'pointer', fontSize: 14, fontWeight: 600,
            textTransform: 'capitalize',
            transition: 'all 0.18s',
          }}>
            {tabKey}
          </button>
        ))}
      </nav>

      <main className="tablet-fade-in" style={{ maxWidth: 1180, margin: '0 auto', padding: '28px 24px', position: 'relative', zIndex: 1 }}>

        {/* ── Companies tab ── */}
        {tab === 'companies' && (
          <>
            <p style={{ color: 'rgba(226,232,240,0.55)', fontSize: 13, marginBottom: 20 }}>
              {companies.length} {companies.length === 1 ? 'company' : 'companies'} registered
            </p>

            {companiesQuery.isLoading && <p style={{ color: 'rgba(226,232,240,0.55)' }}>Loading…</p>}

            <div className="adm-stagger" style={{ display: 'grid', gap: 14 }}>
              {companies.map((company, idx) => (
                <div key={company.id} className="adm-card adm-card-hover tablet-fade-up" style={{ overflow: 'hidden', animationDelay: `${idx * 60}ms` }}>

                  {/* Company header */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 18px', background: 'rgba(var(--adm-bg-rgb),0.5)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                    {company.logoUrl && (
                      <img src={getPhotoUrl(company.logoUrl)} alt={company.name} style={{ width: 36, height: 36, borderRadius: 6, objectFit: 'cover' }} />
                    )}
                    <div style={{ flex: 1 }}>
                      {editingCompanyId === company.id ? (
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <input
                            autoFocus
                            value={nameDraft}
                            onChange={(e) => setNameDraft(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter' && nameDraft.trim()) renameCompany.mutate({ id: company.id, name: nameDraft.trim() }); if (e.key === 'Escape') setEditingCompanyId(null); }}
                            style={{ ...inputStyle, fontWeight: 700, fontSize: 15, padding: '4px 8px', flex: 1, minWidth: 0 }}
                          />
                          <button
                            onClick={() => { if (nameDraft.trim()) renameCompany.mutate({ id: company.id, name: nameDraft.trim() }); }}
                            disabled={!nameDraft.trim() || renameCompany.isPending}
                            style={{ ...btnStyle, fontSize: 12, padding: '5px 10px' }}
                          >
                            {renameCompany.isPending ? 'Saving…' : 'Save'}
                          </button>
                          <button onClick={() => setEditingCompanyId(null)} style={{ ...btnStyle, background: '#334155', fontSize: 12, padding: '5px 10px' }}>Cancel</button>
                        </div>
                      ) : (
                        <p style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>{company.name}</p>
                      )}
                      <p style={{ margin: 0, fontSize: 12, color: 'rgba(226,232,240,0.55)' }}>
                        Owner:{' '}
                        <span style={{ color: '#a78bfa', fontWeight: 600 }}>{company.owner.username}</span>
                        <span style={{ marginLeft: 6, padding: '1px 6px', background: '#7c3aed', borderRadius: 4, fontSize: 10, fontWeight: 700 }}>OWNER</span>
                      </p>
                    </div>
                    {editingCompanyId !== company.id && (
                      <button
                        onClick={() => { setEditingCompanyId(company.id); setNameDraft(company.name); }}
                        style={{ ...btnStyle, background: 'rgba(167,139,250,0.15)', color: '#c4b5fd', border: '1px solid rgba(167,139,250,0.4)', fontSize: 12, padding: '5px 10px' }}
                      >
                        Rename
                      </button>
                    )}
                    <button
                      onClick={() => { if (confirm(`Delete company "${company.name}" and all its restaurants?`)) deleteCompany.mutate(company.id); }}
                      style={{ ...btnStyle, background: '#dc2626', fontSize: 12, padding: '5px 10px' }}
                    >
                      Delete company
                    </button>
                  </div>

                  {/* Restaurants under company */}
                  <div style={{ padding: '10px 16px 14px' }}>
                    <p style={{ margin: '0 0 8px', fontSize: 12, color: 'rgba(226,232,240,0.45)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      Restaurants ({company.restaurants.length})
                    </p>
                    {company.restaurants.length === 0 ? (
                      <p style={{ margin: 0, color: 'rgba(226,232,240,0.45)', fontSize: 13 }}>No restaurants yet.</p>
                    ) : (
                      <div style={{ display: 'grid', gap: 8 }}>
                        {company.restaurants.map((r) => (
                          <div key={r.id} style={{ padding: '10px 12px', background: 'rgba(var(--adm-bg-rgb),0.5)', borderRadius: 7 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            {r.logoUrl && (
                              <img src={getPhotoUrl(r.logoUrl)} alt={r.name || company.name} style={{ width: 32, height: 32, borderRadius: 5, objectFit: 'cover' }} />
                            )}
                            {editingRestaurantId === r.id ? (
                              <div style={{ flex: 1, display: 'flex', gap: 6, alignItems: 'center' }}>
                                <input
                                  autoFocus
                                  value={nameDraft}
                                  onChange={(e) => setNameDraft(e.target.value)}
                                  onKeyDown={(e) => { if (e.key === 'Enter') renameRestaurant.mutate({ id: r.id, name: nameDraft.trim() }); if (e.key === 'Escape') setEditingRestaurantId(null); }}
                                  placeholder={company.name}
                                  style={{ ...inputStyle, fontWeight: 600, fontSize: 14, padding: '4px 8px', flex: 1, minWidth: 0 }}
                                />
                                <button
                                  onClick={() => renameRestaurant.mutate({ id: r.id, name: nameDraft.trim() })}
                                  disabled={renameRestaurant.isPending}
                                  style={{ ...btnStyle, fontSize: 11, padding: '4px 8px' }}
                                >
                                  {renameRestaurant.isPending ? 'Saving…' : 'Save'}
                                </button>
                                <button onClick={() => setEditingRestaurantId(null)} style={{ ...btnStyle, background: '#334155', fontSize: 11, padding: '4px 8px' }}>Cancel</button>
                              </div>
                            ) : (
                              <>
                                <div style={{ flex: 1 }}>
                                  <p style={{ margin: 0, fontWeight: 600, fontSize: 14 }}>{r.name || company.name}</p>
                                  {r.address && <p style={{ margin: 0, fontSize: 12, color: 'rgba(226,232,240,0.5)' }}>{r.address}</p>}
                                </div>
                                <button
                                  onClick={() => { setEditingRestaurantId(r.id); setNameDraft(r.name); }}
                                  style={{ ...btnStyle, background: 'rgba(167,139,250,0.15)', color: '#c4b5fd', border: '1px solid rgba(167,139,250,0.4)', fontSize: 11, padding: '4px 8px' }}
                                >
                                  Rename
                                </button>
                                <button
                                  onClick={() => { if (confirm(`Delete restaurant "${r.name || company.name}"?`)) deleteRestaurant.mutate(r.id); }}
                                  style={{ ...btnStyle, background: '#7f1d1d', fontSize: 11, padding: '4px 8px' }}
                                >
                                  Delete
                                </button>
                              </>
                            )}
                          </div>
                          <ModuleSwitches
                            restaurant={restaurantsById.get(r.id)}
                            busy={setModule.isPending}
                            onToggle={(key, value) => setModule.mutate({ id: r.id, key, value })}
                          />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {companies.length === 0 && !companiesQuery.isLoading && (
                <p style={{ color: 'rgba(226,232,240,0.45)' }}>No companies registered yet.</p>
              )}

              {unassignedRestaurants.length > 0 && (
                <div className="adm-card tablet-fade-up" style={{ overflow: 'hidden' }}>
                  <div style={{ padding: '14px 18px', background: 'rgba(var(--adm-bg-rgb),0.5)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                    <p style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>Restaurants without a company</p>
                    <p style={{ margin: '2px 0 0', fontSize: 12, color: 'rgba(226,232,240,0.5)' }}>
                      Not listed under any company above — their modules are managed here.
                    </p>
                  </div>
                  <div style={{ padding: '10px 16px 14px', display: 'grid', gap: 8 }}>
                    {unassignedRestaurants.map((r) => (
                      <div key={r.id} style={{ padding: '10px 12px', background: 'rgba(var(--adm-bg-rgb),0.5)', borderRadius: 7 }}>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: 14 }}>{r.name}</p>
                        {r.address && <p style={{ margin: 0, fontSize: 12, color: 'rgba(226,232,240,0.5)' }}>{r.address}</p>}
                        <ModuleSwitches
                          restaurant={r}
                          busy={setModule.isPending}
                          onToggle={(key, value) => setModule.mutate({ id: r.id, key, value })}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {moduleError && (
                <p style={{ color: '#fca5a5', fontSize: 13, margin: 0 }}>{moduleError}</p>
              )}
            </div>
          </>
        )}

        {/* ── Users tab ── */}
        {tab === 'users' && (
          <>
            <section style={{ background: 'rgba(var(--adm-surface-rgb),0.4)', padding: 20, borderRadius: 8, marginBottom: 24 }}>
              <h2 style={{ marginTop: 0, fontSize: 16 }}>Create user</h2>
              <div className="adm-stagger" style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                <input placeholder="Username" value={uName} onChange={(e) => setUName(e.target.value)} style={inputStyle} />
                <input placeholder="Password" type="password" value={uPwd} onChange={(e) => setUPwd(e.target.value)} style={inputStyle} />
                <select value={uRole} onChange={(e) => setURole(e.target.value as AdminRole)} style={inputStyle}>
                  {ASSIGNABLE_ROLES.map(([role, label]) => <option key={role} value={role}>{label}</option>)}
                </select>
                {RESTAURANT_AFFILIATED.includes(uRole) && (
                  <select value={uRestaurantId} onChange={(e) => setURestaurantId(e.target.value)} style={inputStyle}>
                    <option value="">Assign restaurant…</option>
                    {allRestaurants.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}{r.name !== r.company ? ` — ${r.company}` : ''}</option>
                    ))}
                  </select>
                )}
              </div>
              {uRole === 'RESTAURANT_MANAGER' && (
                <p style={{ color: 'rgba(226,232,240,0.5)', fontSize: 12, marginTop: 8 }}>
                  Events created at this restaurant are mirrored into this manager's expense ledger
                  (morning → Nahor, afternoon → Fotiha, evening → Wedding).
                </p>
              )}
              {uRole === 'COMPANY_OWNER' && (
                <p style={{ color: 'rgba(226,232,240,0.5)', fontSize: 12, marginTop: 8 }}>
                  Sees the statistics of every restaurant on the platform, read-only, and keeps private notes.
                  Signs in at v-menu.uz/login and works at company.v-menu.uz.
                </p>
              )}
              {uError && <p style={{ color: '#f87171', marginTop: 8 }}>{uError}</p>}
              <button
                onClick={() => createUser.mutate()}
                disabled={!uName.trim() || !uPwd || createUser.isPending}
                style={{ ...btnStyle, marginTop: 12, opacity: (!uName.trim() || !uPwd) ? 0.5 : 1 }}
              >
                {createUser.isPending ? 'Creating...' : 'Create'}
              </button>
            </section>

            <section>
              <h2 style={{ fontSize: 16, marginBottom: 12 }}>All users ({users.length})</h2>
              <div style={{ display: 'grid', gap: 8 }}>
                {users.map((u) => (
                  <Fragment key={u.id}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 12, background: 'rgba(var(--adm-surface-rgb),0.4)', borderRadius: 8, flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: 160 }}>
                      <p style={{ margin: 0, fontWeight: 600 }}>{u.username}</p>
                      <p style={{ margin: 0, fontSize: 12, color: 'rgba(226,232,240,0.55)' }}>
                        {companies.find((c) => c.owner.id === u.id)?.name
                          ?? companies.flatMap((c) => c.restaurants).find((r) => r.id === u.restaurantId)?.name
                          ?? (u.role === 'CHIEF_ADMIN' ? '— system —' : u.role === 'COMPANY_OWNER' ? '— all restaurants —' : '— unassigned —')}
                      </p>
                    </div>
                    <select
                      value={u.role}
                      onChange={(e) => {
                        const role = e.target.value as AdminRole;
                        // Applied the moment it is picked, so a slip of the hand on
                        // this one would open every restaurant's figures.
                        if (role === 'COMPANY_OWNER' && !confirm(`Give ${u.username} access to the statistics of EVERY restaurant?`)) return;
                        updateRole.mutate({ id: u.id, role });
                      }}
                      disabled={u.role === 'CHIEF_ADMIN'}
                      style={{ ...inputStyle, width: 130 }}
                    >
                      {u.role === 'CHIEF_ADMIN' && <option value="CHIEF_ADMIN">CHIEF_ADMIN</option>}
                      {ASSIGNABLE_ROLES.map(([role, label]) => <option key={role} value={role}>{label}</option>)}
                    </select>
                    {RESTAURANT_AFFILIATED.includes(u.role) && (
                      <select
                        value={u.restaurantId ?? ''}
                        onChange={(e) => updateUserRestaurant.mutate({ id: u.id, restaurantId: e.target.value || null })}
                        disabled={updateUserRestaurant.isPending}
                        title="Affiliated restaurant"
                        style={{ ...inputStyle, width: 180 }}
                      >
                        <option value="">— unassigned —</option>
                        {allRestaurants.map((r) => (
                          <option key={r.id} value={r.id}>{r.name}{r.name !== r.company ? ` — ${r.company}` : ''}</option>
                        ))}
                      </select>
                    )}
                    <button
                      onClick={() => setEditingUserId(editingUserId === u.id ? null : u.id)}
                      style={{
                        padding: '6px 12px', fontSize: 12, fontWeight: 600,
                        borderRadius: 8,
                        background: editingUserId === u.id ? 'rgba(var(--adm-accent-rgb),0.18)' : 'rgba(var(--adm-accent-rgb),0.08)',
                        color: 'var(--adm-accent)',
                        border: '1px solid rgba(var(--adm-accent-rgb),0.35)',
                        cursor: 'pointer', flexShrink: 0,
                      }}
                    >
                      Edit credentials
                    </button>
                    {u.role !== 'CHIEF_ADMIN' && (
                      <button
                        onClick={() => { if (confirm(u.role === 'COMPANY_OWNER' ? `Delete ${u.username}? All their notes will be deleted too, and cannot be recovered.` : `Delete user ${u.username}?`)) deleteUser.mutate(u.id); }}
                        style={{ ...btnStyle, background: '#dc2626' }}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                  {editingUserId === u.id && (
                    <EditCredentialsForm
                      userId={u.id}
                      currentUsername={u.username}
                      onClose={() => setEditingUserId(null)}
                      invalidateKeys={[['cad-users']]}
                      locale="en"
                    />
                  )}
                  </Fragment>
                ))}
              </div>
            </section>
          </>
        )}

        {tab === 'devices' && <DevicesPanel locale="en" />}
      </main>
    </div>
  );
};

// One row of module switches for a restaurant. `restaurant` is undefined while
// the flat list is still loading, which is why the switches render disabled
// rather than defaulting to "off" — showing a paid module as revoked, even for a
// moment, is worse than showing nothing.
const ModuleSwitches = ({ restaurant, busy, onToggle }: {
  restaurant?: Restaurant;
  busy: boolean;
  onToggle: (key: ModuleKey, value: boolean) => void;
}) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
    {MODULES.map((m) => {
      const on = !!restaurant?.[m.key];
      return (
        <button
          key={m.key}
          type="button"
          title={m.hint}
          disabled={!restaurant || busy}
          onClick={() => restaurant && onToggle(m.key, !on)}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 7,
            padding: '5px 10px', borderRadius: 999, fontSize: 11.5, fontWeight: 600,
            cursor: restaurant && !busy ? 'pointer' : 'default',
            background: on ? 'rgba(34,197,94,0.14)' : 'rgba(var(--adm-bg-rgb),0.6)',
            color: on ? '#86efac' : 'rgba(226,232,240,0.5)',
            border: `1px solid ${on ? 'rgba(34,197,94,0.45)' : 'rgba(255,255,255,0.1)'}`,
            opacity: restaurant ? 1 : 0.5,
            transition: 'all 0.18s',
          }}
        >
          <span style={{
            width: 22, height: 12, borderRadius: 999, flexShrink: 0, position: 'relative',
            background: on ? '#22c55e' : 'rgba(148,163,184,0.35)', transition: 'background 0.18s',
          }}>
            <span style={{
              position: 'absolute', top: 2, left: on ? 12 : 2,
              width: 8, height: 8, borderRadius: '50%', background: '#fff', transition: 'left 0.18s',
            }} />
          </span>
          {m.label}
        </button>
      );
    })}
  </div>
);

const inputStyle: React.CSSProperties = {
  padding: '8px 12px', height: 40, background: 'rgba(var(--adm-bg-rgb),0.5)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: 6,
  color: '#e2e8f0', fontSize: 14, fontFamily: 'inherit',
};

const btnStyle: React.CSSProperties = {
  padding: '8px 14px', background: '#3b82f6', border: 'none', borderRadius: 6,
  color: '#fff', cursor: 'pointer', fontSize: 13, fontWeight: 600,
};
