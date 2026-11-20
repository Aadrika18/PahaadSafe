import { jsPDF } from 'jspdf';
import type { PlanResponse } from '../types/pahaadsafe';

export function downloadTravelAssessmentPdf(plan: PlanResponse): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 42;
  const maxW = pageW - margin * 2;
  let y = 44;

  const checkPage = (needed = 60) => {
    if (y + needed > doc.internal.pageSize.getHeight() - 48) {
      doc.addPage();
      y = 44;
    }
  };

  const addHeading = (title: string) => {
    checkPage(40);
    y += 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(23, 43, 33);
    doc.text(title, margin, y);
    y += 5;
    doc.setDrawColor(210, 218, 212);
    doc.line(margin, y, pageW - margin, y);
    y += 14;
  };

  const addParagraph = (text: string, fontSize = 9.5, muted = false) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(muted ? 92 : 30, muted ? 103 : 45, muted ? 96 : 38);
    const lines = doc.splitTextToSize(text, maxW) as string[];
    checkPage(lines.length * (fontSize + 3) + 6);
    doc.text(lines, margin, y);
    y += lines.length * (fontSize + 3) + 4;
  };

  // Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(23, 43, 33);
  doc.text('PahaadSafe — Mountain Travel Risk Assessment Report', margin, y);
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(92, 103, 96);
  doc.text(
    `Generated: ${new Date().toISOString()}  |  Study Corridor: Dehradun–Mussoorie (Uttarakhand, India)`,
    margin,
    y
  );
  y += 18;

  // Disclaimer Box
  doc.setFillColor(247, 248, 246);
  doc.setDrawColor(210, 218, 212);
  const discLines = doc.splitTextToSize(plan.disclaimer, maxW - 16) as string[];
  const boxH = discLines.length * 12 + 14;
  doc.rect(margin, y, maxW, boxH, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(70, 82, 75);
  doc.text(discLines, margin + 8, y + 14);
  y += boxH + 12;

  // 1. Journey Details
  addHeading('1. Journey Details & Assessment Summary');
  addParagraph(
    `Origin: ${plan.origin.name} (${plan.origin.road_segment_id})\n` +
      `Destination: ${plan.destination.name} (${plan.destination.road_segment_id})\n` +
      `Travel Date: ${plan.request.travel_date}   |   Departure Time: ${plan.request.departure_time} IST   |   Vehicle: ${plan.request.vehicle_type}\n` +
      `Overall Primary Route (SH-01) Classification: ${plan.primary_route.risk_level} ` +
      `(Score: ${plan.primary_route.overall_score ?? 'Unavailable'}/100, Distance-weighted: ${plan.primary_route.distance_weighted_score ?? 'Unavailable'}/100, Max segment: ${plan.primary_route.max_segment_score ?? 'Unavailable'}/100)`
  );
  if (plan.return_date_assessment) {
    addParagraph(
      `Return Date (${plan.return_date_assessment.date}): ${plan.return_date_assessment.risk_level} — ${plan.return_date_assessment.note}`
    );
  }

  // 2. Weather Forecast & Provenance
  addHeading('2. Weather Forecast & Data Availability');
  addParagraph(
    `Forecast Status: ${plan.data_provenance.forecast_status} (Horizon: ${plan.data_provenance.forecast_horizon_start ?? 'N/A'} to ${plan.data_provenance.forecast_horizon_end ?? 'N/A'})\n` +
      `Source: ${plan.data_provenance.weather_source}\n` +
      (plan.weather_summary.available
        ? `Condition at departure: ${plan.weather_summary.condition_label} | Departure hour rain: ${plan.weather_summary.departure_hour_rain_mm ?? 0} mm | 24h accumulation: ${plan.weather_summary.rain_24h_mm ?? 0} mm | 72h rolling: ${plan.weather_summary.rain_72h_mm ?? 0} mm | Temp: ${plan.weather_summary.temp_c ?? 'N/A'} °C | Wind: ${plan.weather_summary.wind_kmh ?? 'N/A'} km/h`
        : 'Weather forecast is unavailable for the selected travel date; dynamic rainfall exposure is marked unavailable.')
  );

  // 3. Risk Contribution Breakdown
  addHeading('3. Explainable Risk Breakdown (SH-01 Primary Corridor)');
  for (const c of plan.primary_route.contributions) {
    addParagraph(
      `• ${c.factor} (${c.weight_pct}% weight): ${
        c.raw_score !== null ? `${c.raw_score}/100 (weighted: ${c.weighted_contribution})` : 'Unavailable'
      } — ${c.detail}`
    );
  }
  if (plan.experimental_ml.available) {
    addParagraph(
      `• Experimental ML Corridor-Day Probability (Random Forest LOYO-CV, n=58): ${(
        (plan.experimental_ml.corridor_day_probability ?? 0) * 100
      ).toFixed(1)}% — ${plan.experimental_ml.model_note}`,
      8.5,
      true
    );
  }

  // 4. Segment-wise Risk Breakdown
  addHeading('4. Road Segment-wise Risk & Historical Exposure');
  for (const seg of plan.primary_route.segment_assessments) {
    addParagraph(
      `${seg.road_segment_id} (${seg.length_km} km) — ${seg.segment_name}\n` +
        `  Risk: ${seg.risk_level} (${seg.overall_score ?? 'Unavailable'}/100) | Historical Landslides: ${seg.landslide_count} | Closures: ${seg.closure_count} | 24h Rain: ${seg.rain_24h_mm ?? 'N/A'} mm`,
      8.8
    );
  }

  // 5. Alternative Routes Comparison
  addHeading('5. Alternative Route Comparison');
  for (const alt of plan.alternative_routes) {
    addParagraph(
      `${alt.route_id} — ${alt.route_name}\n` +
        `  Distance: ${alt.distance_km} km | Free-flow est.: ${alt.est_freeflow_min ?? 'N/A'} min | Risk: ${alt.risk_level} (${alt.overall_score ?? 'Unavailable'}/100) | Available: ${alt.is_available ? 'Yes (with caution)' : 'Restricted / Not recommended'}\n` +
        (alt.restriction_reasons.length > 0
          ? `  Restrictions: ${alt.restriction_reasons.join(' ')}`
          : `  Notes: ${alt.explanation[0] || ''}`),
      8.8
    );
  }

  // 6. Sources, Missing Data & Recommendations
  addHeading('6. Recommendations, Missing Information & Sources');
  for (const rec of plan.recommendation_summary) {
    addParagraph(`• ${rec}`, 9);
  }
  for (const m of plan.missing_or_unavailable) {
    addParagraph(`• Missing / Unavailable: ${m}`, 8.5, true);
  }
  addParagraph(
    `Historical Dataset Span: ${plan.data_provenance.historical_dataset_span} (34 documented landslides, 33 closures, OpenStreetMap/OSRM verified geometries). Forecast retrieved UTC: ${plan.data_provenance.forecast_retrieved_at_utc ?? 'N/A'}.`,
    8.2,
    true
  );

  doc.save(`PahaadSafe_Assessment_${plan.request.travel_date}.pdf`);
}
