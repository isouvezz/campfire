'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Breadcrumb } from '@/components/Breadcrumb';
import {
  Save, Archive, Trash2, Plus, X, Upload,
  Users, Hash, ClipboardList, BarChart3,
} from 'lucide-react';
import { CSVImportModal } from '@/components/CSVImportModal';
import { useToast } from '@/components/Toast';
import { ROLE_LABELS, CLASS_ROLES } from '@/lib/constants';
import { buildArchiveTogglePayload } from '../_lib';
import {
  ROLE_GROUP_ORDER,
  getMemberAvatarBadgeClass,
  getNameInitial,
  formatAttendanceTime,
  formatAttendanceLeftTime,
  formatAttendanceDurationMinutes,
  extractClassErrorMessage,
  buildPatchInfoBody,
  buildAddMemberBody,
  buildBulkMembersPayload,
  buildCreateChannelBody,
  buildRoleChangeBody,
  filterEnrollmentsByRole,
  getInstructors,
} from './_lib';

type Tab = 'info' | 'channels' | 'members' | 'groups' | 'attendance' | 'activity';

interface ClassDetail {
  id: string;
  name: string;
  description: string | null;
  isArchived: boolean;
  createdAt: string;
  channels: Array<{ id: string; name: string; type: string; createdAt: string }>;
  enrollments: Array<{ id: string; role: string; enrolledAt: string; user: { id: string; name: string; email: string } }>;
}

interface AttendanceRecord {
  id: string;
  joinedAt: string;
  leftAt: string | null;
  duration: number | null;
  user: { name: string; email: string };
}

export default function ClassDetailPage() {
  const params = useParams();
  const router = useRouter();
  const classId = params['classId'] as string;

  const [cls, setCls] = useState<ClassDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>('info');

  // Info tab state
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [saving, setSaving] = useState(false);

  // Channel tab state
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelType, setNewChannelType] = useState('TEXT');
  const [creatingChannel, setCreatingChannel] = useState(false);
  const [deleteChannelId, setDeleteChannelId] = useState<string | null>(null);

  // Member tab state
  const [addEmail, setAddEmail] = useState('');
  const [addRole, setAddRole] = useState('STUDENT');
  const [addingMember, setAddingMember] = useState(false);
  const [removeMemberId, setRemoveMemberId] = useState<string | null>(null);
  const [showMemberCSV, setShowMemberCSV] = useState(false);

  // Attendance tab state
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [loadingAttendance, setLoadingAttendance] = useState(false);

  // Activity tab state
  const [activityStats, setActivityStats] = useState<{ messageCount: number; todayMessages: number } | null>(null);
  const [activityError, setActivityError] = useState(false);

  // Delete class dialog
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  // Role change confirm dialog
  const [pendingRoleChange, setPendingRoleChange] = useState<{ enrollmentId: string; newRole: string } | null>(null);

  const { toast } = useToast();

  const loadClass = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}`);
      if (res.ok) {
        const json = await res.json();
        const data = json.data;
        setCls(data);
        setEditName(data.name);
        setEditDesc(data.description ?? '');
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, [classId]);

  useEffect(() => { loadClass(); }, [loadClass]);

  const loadAttendance = useCallback(async () => {
    setLoadingAttendance(true);
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}/attendance`);
      if (res.ok) {
        const json = await res.json();
        setAttendance(json.data ?? []);
      } else {
        console.warn('[admin/class] attendance load 실패', res.status);
      }
    } catch (err) { console.warn('[admin/class] attendance fetch 에러', err); }
    setLoadingAttendance(false);
  }, [classId]);

  const loadActivity = useCallback(async () => {
    setActivityError(false);
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}/activity`);
      if (res.ok) {
        const json = await res.json();
        setActivityStats(json.data ?? null);
      } else {
        setActivityError(true);
      }
    } catch { setActivityError(true); }
  }, [classId]);

  useEffect(() => {
    if (activeTab === 'attendance') loadAttendance();
    if (activeTab === 'activity') loadActivity();
  }, [activeTab, loadAttendance, loadActivity]);

  const handleSaveInfo = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPatchInfoBody(editName, editDesc)),
      });
      if (res.ok) { toast('저장되었습니다', 'success'); await loadClass(); }
      else toast('저장 실패', 'error');
    } catch { toast('저장 실패', 'error'); }
    setSaving(false);
  };

  const handleArchive = async () => {
    if (!cls) return;
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildArchiveTogglePayload(cls.isArchived)),
      });
      if (res.ok) toast(cls.isArchived ? '클래스를 활성화했습니다' : '클래스를 보관했습니다', 'success');
      else toast('상태 변경 실패', 'error');
    } catch { toast('상태 변경 실패', 'error'); }
    await loadClass();
  };

  const handleDeleteClass = async () => {
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}`, { method: 'DELETE' });
      if (res.ok) {
        toast('클래스를 삭제했습니다', 'success');
        router.push('/classes');
      } else {
        toast('삭제 실패', 'error');
      }
    } catch { toast('삭제 실패', 'error'); }
  };

  const handleCreateChannel = async () => {
    if (!newChannelName.trim()) return;
    setCreatingChannel(true);
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}/channels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildCreateChannelBody(newChannelName, newChannelType)),
      });
      if (res.ok) {
        toast('채널을 생성했습니다', 'success');
        setNewChannelName('');
        await loadClass();
      } else {
        toast('채널 생성 실패', 'error');
      }
    } catch { toast('채널 생성 실패', 'error'); }
    setCreatingChannel(false);
  };

  const handleDeleteChannel = async () => {
    if (!deleteChannelId) return;
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}/channels/${deleteChannelId}`, { method: 'DELETE' });
      if (res.ok) toast('채널을 삭제했습니다', 'success');
      else toast('채널 삭제 실패', 'error');
    } catch { toast('채널 삭제 실패', 'error'); }
    setDeleteChannelId(null);
    await loadClass();
  };

  const handleAddMember = async () => {
    if (!addEmail.trim()) return;
    setAddingMember(true);
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildAddMemberBody(addEmail, addRole)),
      });
      if (res.ok) {
        toast('멤버를 추가했습니다', 'success');
        setAddEmail('');
        await loadClass();
      } else {
        const json = await res.json().catch(() => ({} as Record<string, unknown>));
        toast(extractClassErrorMessage(json, '멤버 추가 실패'), 'error');
      }
    } catch { toast('멤버 추가 실패', 'error'); }
    setAddingMember(false);
  };

  const handleRemoveMember = async () => {
    if (!removeMemberId) return;
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}/members/${removeMemberId}`, { method: 'DELETE' });
      if (res.ok) toast('멤버를 제거했습니다', 'success');
      else toast('멤버 제거 실패', 'error');
    } catch { toast('멤버 제거 실패', 'error'); }
    setRemoveMemberId(null);
    await loadClass();
  };

  const handleBulkMembers = async (rows: Record<string, string>[]) => {
    const res = await fetch(`/admin/api/v1/admin/classes/${classId}/members/bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildBulkMembersPayload(rows)),
    });
    const json = await res.json();
    if (res.ok) {
      await loadClass();
      return { success: json.data?.added ?? 0, failed: json.data?.failed ?? 0, errors: json.data?.errors };
    }
    return { success: 0, failed: rows.length, errors: [extractClassErrorMessage(json, '요청 실패')] };
  };

  const handleRoleChange = async () => {
    if (!pendingRoleChange) return;
    const { enrollmentId, newRole } = pendingRoleChange;
    setPendingRoleChange(null);
    try {
      const res = await fetch(`/admin/api/v1/admin/classes/${classId}/members/${enrollmentId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildRoleChangeBody(newRole)),
      });
      if (res.ok) toast('역할을 변경했습니다', 'success');
      else toast('역할 변경 실패', 'error');
    } catch { toast('역할 변경 실패', 'error'); }
    await loadClass();
  };

  const tabs: { key: Tab; label: string; icon: React.ElementType; href?: string }[] = [
    { key: 'info', label: '기본 정보', icon: ClipboardList },
    { key: 'channels', label: '채널', icon: Hash },
    { key: 'members', label: '멤버', icon: Users },
    { key: 'groups', label: '그룹', icon: Users, href: `/classes/${classId}/groups` },
    { key: 'attendance', label: '출석', icon: ClipboardList },
    { key: 'activity', label: '활동', icon: BarChart3 },
  ];

  if (isLoading) {
    return (
      <div className="flex min-h-screen bg-zinc-950">
        <AdminSidebar active="classes" />
        <main className="flex-1 p-8">
          <div className="animate-pulse space-y-4">
            <div className="h-8 w-48 rounded bg-zinc-800" />
            <div className="h-64 rounded-xl bg-zinc-800/50" />
          </div>
        </main>
      </div>
    );
  }

  if (!cls) {
    return (
      <div className="flex min-h-screen bg-zinc-950">
        <AdminSidebar active="classes" />
        <main className="flex flex-1 items-center justify-center">
          <p className="text-zinc-500">클래스를 찾을 수 없습니다</p>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="classes" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '클래스 관리', href: '/classes' }, { label: cls.name }]} />

        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">{cls.name}</h1>
          <p className="mt-1 text-sm text-zinc-500">{cls.description || '설명 없음'}</p>
        </div>

        {/* Tab navigation */}
        <div className="mb-6 flex gap-1 rounded-lg border border-zinc-800 bg-[#1e1f22] p-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                onClick={() => tab.href ? router.push(tab.href) : setActiveTab(tab.key)}
                className={`flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-medium transition-colors ${
                  activeTab === tab.key ? 'bg-zinc-700 text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <Icon size={14} />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Info Tab */}
        {activeTab === 'info' && (
          <div className="space-y-6">
            <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-6">
              <h3 className="mb-4 text-sm font-semibold text-white">기본 정보 수정</h3>
              <div className="space-y-4">
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">클래스명</label>
                  <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-500">설명</label>
                  <textarea value={editDesc} onChange={(e) => setEditDesc(e.target.value)} rows={3} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none" />
                </div>
                <button onClick={handleSaveInfo} disabled={saving} className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-40">
                  <Save size={14} /> {saving ? '저장 중...' : '저장'}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-6">
              <h3 className="mb-4 text-sm font-semibold text-white">강사 목록</h3>
              <div className="space-y-2">
                {getInstructors(cls.enrollments).map((e) => (
                  <div key={e.id} className="flex items-center gap-2 text-sm text-zinc-300">
                    <span className="inline-block h-6 w-6 rounded-full bg-yellow-500/20 text-center text-xs leading-6 text-yellow-400">
                      {getNameInitial(e.user.name)}
                    </span>
                    {e.user.name} <span className="text-zinc-600">({e.user.email})</span>
                  </div>
                ))}
                {getInstructors(cls.enrollments).length === 0 && (
                  <p className="text-sm text-zinc-600">강사가 없습니다</p>
                )}
              </div>
            </div>

            <div className="flex gap-3">
              <button onClick={handleArchive} className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-400 hover:bg-zinc-700 hover:text-yellow-400">
                <Archive size={14} /> {cls.isArchived ? '보관 해제' : '보관'}
              </button>
              <button onClick={() => setShowDeleteDialog(true)} className="flex items-center gap-1.5 rounded-lg border border-red-800/50 px-4 py-2 text-sm text-red-400 hover:bg-red-600/10">
                <Trash2 size={14} /> 클래스 삭제
              </button>
            </div>
          </div>
        )}

        {/* Channels Tab */}
        {activeTab === 'channels' && (
          <div className="space-y-4">
            <div className="flex gap-3">
              <input type="text" value={newChannelName} onChange={(e) => setNewChannelName(e.target.value)} placeholder="채널명" className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white placeholder-zinc-600 focus:border-zinc-500 focus:outline-none" />
              <select value={newChannelType} onChange={(e) => setNewChannelType(e.target.value)} className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none">
                <option value="TEXT">텍스트</option>
                <option value="ANNOUNCEMENT">공지</option>
                <option value="VOICE">보이스</option>
              </select>
              <button onClick={handleCreateChannel} disabled={creatingChannel || !newChannelName.trim()} className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-40">
                <Plus size={14} /> 채널 생성
              </button>
            </div>

            <div className="space-y-2">
              {cls.channels.map((ch) => (
                <div key={ch.id} className="flex items-center justify-between rounded-lg border border-zinc-800 bg-[#2c2e35] px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Hash size={14} className="text-zinc-500" />
                    <span className="text-sm font-medium text-white">{ch.name}</span>
                    <span className="rounded bg-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-400">{ch.type}</span>
                  </div>
                  <button onClick={() => setDeleteChannelId(ch.id)} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-700 hover:text-red-400">
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              {cls.channels.length === 0 && <p className="py-8 text-center text-sm text-zinc-600">채널이 없습니다</p>}
            </div>
          </div>
        )}

        {/* Members Tab */}
        {activeTab === 'members' && (
          <div className="space-y-6">
            <div className="flex gap-3">
              <input type="email" value={addEmail} onChange={(e) => setAddEmail(e.target.value)} placeholder="이메일" className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white placeholder-zinc-600 focus:border-zinc-500 focus:outline-none" />
              <select value={addRole} onChange={(e) => setAddRole(e.target.value)} className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none">
                {CLASS_ROLES.map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </select>
              <button onClick={handleAddMember} disabled={addingMember || !addEmail.trim()} className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-40">
                <Plus size={14} /> 멤버 추가
              </button>
              <button onClick={() => setShowMemberCSV(true)} className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-400 hover:bg-zinc-700 hover:text-white">
                <Upload size={14} /> CSV 벌크 추가
              </button>
            </div>

            <CSVImportModal
              isOpen={showMemberCSV}
              title="멤버 CSV 벌크 추가"
              description="email, role 컬럼이 포함된 CSV 파일을 업로드하세요. role: STUDENT, ASSISTANT, MANAGER, MENTOR, INSTRUCTOR (한국어 라벨도 인식)"
              requiredColumns={['email']}
              onImport={handleBulkMembers}
              onClose={() => setShowMemberCSV(false)}
            />

            {ROLE_GROUP_ORDER.map((role) => {
              const members = filterEnrollmentsByRole(cls.enrollments, role);
              if (members.length === 0) return null;
              return (
                <div key={role}>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    {ROLE_LABELS[role]} ({members.length})
                  </h4>
                  <div className="space-y-1">
                    {members.map((e) => (
                      <div key={e.id} className="flex items-center justify-between rounded-lg border border-zinc-800/50 bg-[#2c2e35] px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          <span className={`inline-block h-7 w-7 rounded-full text-center text-xs font-medium leading-7 ${getMemberAvatarBadgeClass(e.role)}`}>
                            {getNameInitial(e.user.name)}
                          </span>
                          <div>
                            <span className="text-sm font-medium text-white">{e.user.name}</span>
                            <span className="ml-2 text-xs text-zinc-600">{e.user.email}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            value={e.role}
                            onChange={(ev) => setPendingRoleChange({ enrollmentId: e.id, newRole: ev.target.value })}
                            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs text-white focus:outline-none"
                          >
                            {CLASS_ROLES.map((r) => (
                              <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                            ))}
                          </select>
                          <button onClick={() => setRemoveMemberId(e.id)} className="rounded p-1 text-zinc-500 hover:text-red-400">
                            <X size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Attendance Tab */}
        {activeTab === 'attendance' && (
          <DataTable
            columns={[
              { key: 'user', label: '이름', render: (r: AttendanceRecord) => r.user.name },
              { key: 'email', label: '이메일', render: (r: AttendanceRecord) => r.user.email },
              { key: 'joinedAt', label: '접속 시간', render: (r: AttendanceRecord) => formatAttendanceTime(r.joinedAt) },
              { key: 'leftAt', label: '종료 시간', render: (r: AttendanceRecord) => formatAttendanceLeftTime(r.leftAt) },
              { key: 'duration', label: '시간(분)', render: (r: AttendanceRecord) => formatAttendanceDurationMinutes(r.duration) },
            ] as Column<AttendanceRecord>[]}
            data={attendance}
            isLoading={loadingAttendance}
            emptyMessage="출석 기록이 없습니다"
            emptyIcon={ClipboardList}
          />
        )}

        {/* Activity Tab */}
        {activeTab === 'activity' && (
          <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-6">
            <h3 className="mb-4 text-sm font-semibold text-white">메시지 통계</h3>
            {activityError ? (
              <p className="text-sm text-red-400">활동 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
            ) : activityStats ? (
              <div className="grid grid-cols-2 gap-4">
                <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-4">
                  <div className="text-xs text-zinc-500">전체 메시지</div>
                  <div className="mt-1 text-2xl font-bold text-white">{activityStats.messageCount.toLocaleString()}</div>
                </div>
                <div className="rounded-lg border border-zinc-700 bg-zinc-900 p-4">
                  <div className="text-xs text-zinc-500">오늘 메시지</div>
                  <div className="mt-1 text-2xl font-bold text-white">{activityStats.todayMessages.toLocaleString()}</div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-zinc-600">활동 데이터를 불러오는 중...</p>
            )}
          </div>
        )}

        {/* Dialogs */}
        <ConfirmDialog
          isOpen={!!deleteChannelId}
          title="채널 삭제"
          message="이 채널과 모든 메시지를 삭제하시겠습니까?"
          confirmText="삭제"
          danger
          onConfirm={handleDeleteChannel}
          onCancel={() => setDeleteChannelId(null)}
        />

        <ConfirmDialog
          isOpen={!!removeMemberId}
          title="멤버 제거"
          message="이 멤버를 클래스에서 제거하시겠습니까?"
          confirmText="제거"
          danger
          onConfirm={handleRemoveMember}
          onCancel={() => setRemoveMemberId(null)}
        />

        <ConfirmDialog
          isOpen={!!pendingRoleChange}
          title="역할 변경"
          message={`이 멤버의 역할을 '${pendingRoleChange ? (ROLE_LABELS[pendingRoleChange.newRole] ?? pendingRoleChange.newRole) : ''}'로 변경하시겠습니까?`}
          confirmText="변경"
          onConfirm={handleRoleChange}
          onCancel={() => setPendingRoleChange(null)}
        />

        <ConfirmDialog
          isOpen={showDeleteDialog}
          title="클래스 삭제"
          message={`'${cls.name}' 클래스를 완전히 삭제하시겠습니까? 이 작업은 되돌릴 수 없습니다.`}
          confirmText="삭제"
          danger
          requireInput={cls.name}
          onConfirm={handleDeleteClass}
          onCancel={() => setShowDeleteDialog(false)}
        />
      </main>
    </div>
  );
}
