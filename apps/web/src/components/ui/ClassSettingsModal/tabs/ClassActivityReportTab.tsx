'use client';

import { useState, useEffect, useCallback } from 'react';
import { Loader2, Download } from 'lucide-react';
import type {
  ActivityReportResponseDto,
  ActivityDashboardResponseDto,
  MemberActivityDetailResponseDto,
} from '@campfire/shared';
import type { MemberDetailState } from './ClassActivityReportTab/MemberDetailPanel';
import { RangeSelector } from './ClassActivityReportTab/RangeSelector';
import { ReportTable } from './ClassActivityReportTab/ReportTable';
import { presetToRange, toCsv, type Preset } from './ClassActivityReportTab/_lib';
import { MonitoringTimeSeries } from '../../charts/MonitoringTimeSeries';
import { MonitoringHeatmap } from '../../charts/MonitoringHeatmap';
import { MonitoringChannelPopularity } from '../../charts/MonitoringChannelPopularity';
import { MonitoringMemberTimeline } from '../../charts/MonitoringMemberTimeline';
import { ChartSectionHeader } from '../../ChartSectionHeader';

interface Props {
  classId: string;
}

type ReportState = ActivityReportResponseDto | null | 'loading' | 'error';
type DashboardState =
  | ActivityDashboardResponseDto['data']
  | null
  | 'loading'
  | 'error'
  | 'range-too-large';

export function ClassActivityReportTab({ classId }: Props) {
  const initial = presetToRange('7d');
  const [preset, setPreset] = useState<Preset>('7d');
  const [customStart, setCustomStart] = useState<string>(initial.start);
  const [customEnd, setCustomEnd] = useState<string>(initial.end);
  const [report, setReport] = useState<ReportState>(null);
  const [dashboard, setDashboard] = useState<DashboardState>(null);
  const [className, setClassName] = useState<string>('');
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [detailMap, setDetailMap] = useState<Map<string, MemberDetailState>>(new Map());

  // className 로드 (CSV 파일명용)
  useEffect(() => {
    fetch(`/api/v1/classes/${classId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.data?.name) setClassName(json.data.name);
      })
      .catch(() => {});
  }, [classId]);

  const fetchAll = useCallback(async () => {
    setReport('loading');
    setDashboard('loading');
    const range =
      preset === 'custom'
        ? { start: customStart, end: customEnd }
        : presetToRange(preset);

    const reportP = fetch(
      `/api/v1/classes/${classId}/activity/report?start=${range.start}&end=${range.end}`,
    );
    const dashboardP = fetch(
      `/api/v1/classes/${classId}/activity/dashboard?start=${range.start}&end=${range.end}`,
    );

    const [reportRes, dashboardRes] = await Promise.allSettled([reportP, dashboardP]);

    if (reportRes.status === 'fulfilled' && reportRes.value.ok) {
      try {
        const json = (await reportRes.value.json()) as ActivityReportResponseDto;
        setReport(json);
      } catch {
        setReport('error');
      }
    } else {
      setReport('error');
    }

    if (dashboardRes.status === 'fulfilled') {
      const res = dashboardRes.value;
      if (res.ok) {
        try {
          const json = (await res.json()) as ActivityDashboardResponseDto;
          setDashboard(json.data);
        } catch {
          setDashboard('error');
        }
      } else if (res.status === 400) {
        // RANGE_TOO_LARGE fallback (RangeSelector가 차단하지만 방어).
        try {
          const errJson = (await res.json()) as {
            error?: { code?: string; message?: string };
          };
          if (errJson?.error?.code === 'RANGE_TOO_LARGE') {
            setDashboard('range-too-large');
          } else {
            setDashboard('error');
          }
        } catch {
          setDashboard('error');
        }
      } else {
        setDashboard('error');
      }
    } else {
      setDashboard('error');
    }
  }, [classId, preset, customStart, customEnd]);

  const fetchMemberDetail = useCallback(async (userId: string) => {
    const range = preset === 'custom'
      ? { start: customStart, end: customEnd }
      : presetToRange(preset);

    setDetailMap((prev) => new Map(prev).set(userId, 'loading'));
    try {
      const res = await fetch(
        `/api/v1/classes/${classId}/activity/report/members/${userId}/detail?start=${range.start}&end=${range.end}`
      );
      if (!res.ok) {
        setDetailMap((prev) => new Map(prev).set(userId, 'error'));
        return;
      }
      const json = (await res.json()) as MemberActivityDetailResponseDto;
      setDetailMap((prev) => new Map(prev).set(userId, json.data));
    } catch {
      setDetailMap((prev) => new Map(prev).set(userId, 'error'));
    }
  }, [classId, preset, customStart, customEnd]);

  const handleRowClick = useCallback((userId: string) => {
    if (expandedUserId === userId) {
      setExpandedUserId(null);
      return;
    }
    setExpandedUserId(userId);
    if (!detailMap.has(userId)) {
      void fetchMemberDetail(userId);
    }
  }, [expandedUserId, detailMap, fetchMemberDetail]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  function handleRangeChange(next: { preset: Preset; customStart: string; customEnd: string }) {
    setPreset(next.preset);
    setCustomStart(next.customStart);
    setCustomEnd(next.customEnd);
    setDetailMap(new Map());
    setExpandedUserId(null);
  }

  function handleDownloadCsv() {
    if (report === null || report === 'loading' || report === 'error') return;
    const { content, filename } = toCsv(report, className || classId);
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const reportReady = report !== null && report !== 'loading' && report !== 'error';
  const canDownload = reportReady;
  const dashboardReady =
    dashboard !== null &&
    dashboard !== 'loading' &&
    dashboard !== 'error' &&
    dashboard !== 'range-too-large';
  const isLoading = report === 'loading' || dashboard === 'loading';

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold text-white">활동 리포트</h3>
        <p className="mt-1 text-xs text-zinc-400">
          선택한 기간 동안 클래스 멤버들이 어디서 얼마나 활동했는지 한눈에 보여줍니다. 각 차트의 ⓘ 아이콘을 누르면 자세한 설명이 나옵니다.
        </p>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <RangeSelector
          preset={preset}
          customStart={customStart}
          customEnd={customEnd}
          onChange={handleRangeChange}
        />
        <button
          type="button"
          onClick={handleDownloadCsv}
          disabled={!canDownload}
          className="flex items-center gap-1.5 rounded-md bg-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-600 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download size={12} /> CSV 다운로드
        </button>
      </div>

      {isLoading && (
        <div className="flex items-center justify-center p-12 text-zinc-500">
          <Loader2 className="mr-2 animate-spin" size={16} /> 리포트 생성 중...
        </div>
      )}

      {!isLoading && report === 'error' && (
        <div className="p-4 text-sm text-red-400">리포트 로드 실패</div>
      )}

      {!isLoading && reportReady && (
        <>
          <div className="text-xs text-zinc-500">
            {report.data.range.start} ~ {report.data.range.end} ({report.data.range.totalDays}일)
          </div>

          {/* 차트 영역 */}
          {dashboard === 'range-too-large' && (
            <div className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
              최대 30일까지 조회 가능합니다. 기간을 줄여주세요.
            </div>
          )}
          {dashboard === 'error' && (
            <div className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
              차트 데이터 로드 실패
            </div>
          )}
          {dashboardReady && (
            <div className="space-y-6">
              <section data-testid="report-timeseries-section" className="w-full">
                <ChartSectionHeader
                  title="일별 활동 추이"
                  subtitle="선택한 기간 동안 매일 사람들이 얼마나 머물렀는지 보여줍니다."
                  detail={
                    <>
                      <p className="mb-1.5 font-semibold text-white">두 가지 정보를 같이 봅니다.</p>
                      <ul className="mb-2 list-disc space-y-1 pl-4">
                        <li><span className="text-white">체류 시간 (분)</span> — 그날 모든 멤버가 합쳐서 얼마나 머물렀는지 (왼쪽 축)</li>
                        <li><span className="text-white">활동 사용자 (명)</span> — 그날 한 번이라도 들어왔던 고유 멤버 수 (오른쪽 축)</li>
                      </ul>
                      <p className="text-zinc-400">채팅 채널·음성 채널·라운지·화상 강의·DM 모든 활동을 합산합니다.</p>
                    </>
                  }
                />
                <div className="h-64 w-full">
                  <MonitoringTimeSeries
                    points={dashboard.timeseries}
                    rangeStart={dashboard.rangeStart}
                    rangeEnd={dashboard.rangeEnd}
                    className="h-full w-full"
                  />
                </div>
              </section>

              <section data-testid="report-heatmap-section" className="w-full">
                <ChartSectionHeader
                  title="요일 × 시간대 활동 분포"
                  subtitle="요일과 시간대별로 얼마나 활발했는지 한눈에 보여줍니다."
                  detail={
                    <>
                      <p className="mb-1.5 text-zinc-400">선택한 기간을 요일(일~토)과 시간대(0~23시)로 합산한 활동량입니다. 한국 시간 기준.</p>
                      <p className="mb-1.5"><span className="text-white">색이 진할수록</span> 그 시간대에 활동이 많았던 것입니다. 가장 어두운 색은 활동 0건.</p>
                      <p className="text-zinc-400">"평소 학생들이 언제 모이는지" 파악하거나, "비어 있는 시간을 찾을 때" 도움이 됩니다.</p>
                    </>
                  }
                />
                <MonitoringHeatmap buckets={dashboard.heatmap} />
              </section>

              <section data-testid="report-timeline-section" className="w-full">
                <ChartSectionHeader
                  title="멤버별 활동 타임라인"
                  subtitle="누가 언제 어디서 활동했는지 멤버 한 명씩 막대로 보여줍니다."
                  detail={
                    <>
                      <p className="mb-1.5 text-zinc-400">한 줄이 한 사람이고, 막대 하나가 한 번의 활동 세션입니다.</p>
                      <p className="mb-1.5 font-semibold text-white">색이 활동 종류입니다.</p>
                      <ul className="mb-2 list-disc space-y-0.5 pl-4">
                        <li><span style={{ color: '#3b82f6' }}>파랑</span> — 채팅 채널</li>
                        <li><span style={{ color: '#a855f7' }}>보라</span> — 음성 채널</li>
                        <li><span style={{ color: '#10b981' }}>초록</span> — 라운지</li>
                        <li><span style={{ color: '#f59e0b' }}>주황</span> — 화상 강의</li>
                        <li><span style={{ color: '#ef4444' }}>빨강</span> — DM</li>
                      </ul>
                      <p className="text-zinc-400">막대 위에 마우스를 올리면 정확한 시작·종료 시간이 보입니다.</p>
                    </>
                  }
                />
                <MonitoringMemberTimeline
                  members={dashboard.timeline.members}
                  sessions={dashboard.timeline.sessions}
                  rangeStart={dashboard.rangeStart}
                  rangeEnd={dashboard.rangeEnd}
                />
              </section>

              <section data-testid="report-popularity-section" className="w-full">
                <ChartSectionHeader
                  title="활동 종류·채널 인기도"
                  subtitle="어떤 활동에 시간을 가장 많이 썼는지, 어떤 채널이 인기 있었는지 보여줍니다."
                  detail={
                    <>
                      <p className="mb-1.5"><span className="text-white">위쪽 차트</span> — 5가지 활동 종류(채팅 채널 / 음성 채널 / 라운지 / 화상 강의 / DM)별로 멤버 전체가 누적 사용한 시간입니다.</p>
                      <p className="mb-1.5"><span className="text-white">아래쪽 차트</span> — 가장 인기 있는 채팅 채널·음성 채널 순위(체류 시간 기준).</p>
                      <p className="text-zinc-400">라운지·화상 강의·DM은 채널 단위가 아니라 위쪽 차트에서만 합산되어 보입니다.</p>
                    </>
                  }
                />
                <MonitoringChannelPopularity members={report.data.members} />
              </section>
            </div>
          )}

          {/* 기존 리포트 테이블 + CSV */}
          <section className="w-full">
            <ChartSectionHeader
              title="멤버별 상세 활동 표"
              subtitle="멤버 한 명씩의 상세 활동 통계를 표로 보여줍니다. 행을 클릭하면 채널별 체류가 펼쳐집니다."
              detail={
                <>
                  <p className="mb-1.5 font-semibold text-white">각 컬럼 의미</p>
                  <ul className="mb-2 list-disc space-y-1 pl-4">
                    <li><span className="text-white">활동시간</span> — 채팅 탭(채널·DM)에 머문 총 시간</li>
                    <li><span className="text-white">메시지</span> — 보낸 메시지 수</li>
                    <li><span className="text-white">비디오</span> — 화상 강의에 참여한 시간 (강의 입장~퇴장)</li>
                    <li><span className="text-white">채널 dwell</span> — 채널 한 곳씩의 체류 시간 (행을 클릭해 펼쳐 보기)</li>
                    <li><span className="text-white">출석</span> — 그날 한 번이라도 활동 기록이 있으면 출석 1일로 카운트</li>
                  </ul>
                  <p className="text-zinc-400">우측 상단 "CSV 다운로드" 버튼으로 표를 엑셀로 내려받을 수 있습니다. 휴일·결석은 자동 판정하지 않습니다.</p>
                </>
              }
            />
            {report.data.members.length === 0 ? (
              <div className="p-4 text-sm text-zinc-400">수강생이 없습니다.</div>
            ) : (
              <ReportTable
                members={report.data.members}
                totalDays={report.data.range.totalDays}
                detailMap={detailMap}
                expandedUserId={expandedUserId}
                onRowClick={handleRowClick}
              />
            )}
          </section>
        </>
      )}
    </div>
  );
}
