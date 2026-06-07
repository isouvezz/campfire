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
        <h3 className="text-base font-semibold text-foreground-strong">활동 리포트</h3>
        <p className="mt-1 text-xs text-muted-foreground">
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
          className="flex items-center gap-1.5 rounded-md bg-control px-3 py-1.5 text-xs font-medium text-foreground-bright hover:bg-control-strong disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download size={12} /> CSV 다운로드
        </button>
      </div>

      {isLoading && (
        <div className="flex items-center justify-center p-12 text-subtle-foreground">
          <Loader2 className="mr-2 animate-spin" size={16} /> 리포트 생성 중...
        </div>
      )}

      {!isLoading && report === 'error' && (
        <div className="p-4 text-sm text-red-600 dark:text-red-400">리포트 로드 실패</div>
      )}

      {!isLoading && reportReady && (
        <>
          <div className="text-xs text-subtle-foreground">
            {report.data.range.start} ~ {report.data.range.end} ({report.data.range.totalDays}일)
          </div>

          {/* 차트 영역 */}
          {dashboard === 'range-too-large' && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300">
              최대 30일까지 조회 가능합니다. 기간을 줄여주세요.
            </div>
          )}
          {dashboard === 'error' && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300">
              차트 데이터 로드 실패
            </div>
          )}
          {dashboardReady && (
            <div className="space-y-6">
              <section data-testid="report-timeseries-section" className="w-full">
                <ChartSectionHeader
                  title="일별 활동 추이"
                  subtitle="멤버가 채팅·화상·라운지·강의에 입장한 시각부터 퇴장 시각까지의 시간을 일자별로 합산한 데이터입니다."
                  detail={
                    <>
                      <ul className="mb-2 list-disc space-y-1 pl-4">
                        <li><span className="text-foreground-strong">데이터 원천</span> — 채팅 채널·화상 채널·라운지·화상 강의·DM 각각의 입장/퇴장 이벤트</li>
                        <li><span className="text-foreground-strong">왼쪽 축 (체류 분)</span> — 일자(KST 자정 기준)별로 모든 멤버의 (퇴장 − 입장) 시간 합산</li>
                        <li><span className="text-foreground-strong">오른쪽 축 (활동 사용자 명)</span> — 그날 한 번이라도 입장 기록이 있는 고유 멤버 수</li>
                      </ul>
                      <p className="text-muted-foreground">아직 퇴장 안 한 세션은 지금 시각까지 계산해 포함합니다.</p>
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
                  subtitle="세션 시작 시각을 요일·시간대로 나눠 합산한 활동량입니다. (한국 시간 기준)"
                  detail={
                    <>
                      <ul className="mb-2 list-disc space-y-1 pl-4">
                        <li><span className="text-foreground-strong">데이터 원천</span> — 모든 활동(채팅·화상·라운지·강의·DM)의 입장 이벤트</li>
                        <li><span className="text-foreground-strong">집계 기준</span> — 입장한 <span className="text-foreground-strong">시각</span>의 요일(일~토)과 시간(0~23시)으로 분류해 체류 시간 합산. 예: 23시 입장해 1시 퇴장한 세션은 <span className="text-foreground-strong">23시 셀</span>에 합산됩니다 (구간 분산 X)</li>
                        <li><span className="text-foreground-strong">색 농도</span> — 활동 시간이 많을수록 진한 주황. 가장 어두운 색은 활동 0건</li>
                      </ul>
                    </>
                  }
                />
                <MonitoringHeatmap buckets={dashboard.heatmap} />
              </section>

              <section data-testid="report-timeline-section" className="w-full">
                <ChartSectionHeader
                  title="멤버별 활동 타임라인"
                  subtitle="멤버 각자가 언제 어디에 들어왔다 나갔는지 가로 막대로 표시한 시각화입니다."
                  detail={
                    <>
                      <ul className="mb-2 list-disc space-y-1 pl-4">
                        <li>한 줄 = 한 멤버, 막대 한 개 = 한 번의 입장~퇴장 세션</li>
                        <li>
                          막대 색 = 활동 종류 (
                          <span style={{ color: '#3b82f6' }}>파랑</span> 채팅 /
                          <span style={{ color: '#a855f7' }}> 보라</span> 화상 /
                          <span style={{ color: '#10b981' }}> 초록</span> 라운지 /
                          <span style={{ color: '#f59e0b' }}> 주황</span> 화상 강의 /
                          <span style={{ color: '#ef4444' }}> 빨강</span> DM)
                        </li>
                        <li>가로 좌표 = 시간축, 막대 길이 = 체류 시간</li>
                        <li>막대 위 마우스 hover → 정확한 시작·종료 시각 표시</li>
                      </ul>
                      <p className="text-muted-foreground">아직 퇴장 안 한 세션은 현재 시각까지 그려집니다.</p>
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
                  subtitle="활동 종류 4가지의 누적 체류 시간과 채팅·화상 채널별 인기 순위입니다."
                  detail={
                    <>
                      <ul className="mb-2 list-disc space-y-1 pl-4">
                        <li><span className="text-foreground-strong">위쪽 차트</span> — 활동 종류(채팅 채널 / 화상 채널 / 라운지 / 화상 강의) 각각에 멤버 전체가 머문 시간 합산</li>
                        <li><span className="text-foreground-strong">아래쪽 차트</span> — 채팅·화상 채널별 멤버 전체 체류 시간 순위 (전수 집계, 상위 N개)</li>
                      </ul>
                      <p className="text-muted-foreground">라운지·화상 강의는 채널 단위가 아니라서 아래 순위에는 안 들어가고 위쪽 종합 시간에서만 보입니다. DM은 클래스에 속하지 않는 개인 대화라 활동 리포트에서 제외됩니다.</p>
                    </>
                  }
                />
                <MonitoringChannelPopularity
                  members={report.data.members}
                  channelPopularity={report.data.channelPopularity}
                />
              </section>
            </div>
          )}

          {/* 기존 리포트 테이블 + CSV */}
          <section className="w-full">
            <ChartSectionHeader
              title="멤버별 상세 활동 표"
              subtitle="멤버 한 명씩의 활동시간·메시지·비디오·출석을 표로 정리한 데이터입니다."
              detail={
                <>
                  <ul className="mb-2 list-disc space-y-1 pl-4">
                    <li><span className="text-foreground-strong">활동시간</span> — 채팅 페이지(채널·DM)에 socket 연결되어 있던 누적 시간</li>
                    <li><span className="text-foreground-strong">메시지</span> — 선택 기간에 보낸 메시지 수</li>
                    <li><span className="text-foreground-strong">비디오</span> — 화상 강의에 입장한 시각부터 퇴장한 시각까지의 시간 합산 (강의 1회당 4시간 상한)</li>
                    <li><span className="text-foreground-strong">채널 dwell</span> — 채팅 채널 단위 체류 시간 (행을 클릭하면 펼침)</li>
                    <li><span className="text-foreground-strong">출석</span> — 그날 한 번이라도 활동 기록이 있으면 1일로 카운트. 휴일·결석은 자동 판정 X</li>
                  </ul>
                  <p className="text-muted-foreground">우측 상단 "CSV 다운로드"로 표 그대로 엑셀 저장 가능.</p>
                </>
              }
            />
            {report.data.members.length === 0 ? (
              <div className="p-4 text-sm text-muted-foreground">수강생이 없습니다.</div>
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
