export interface NetworkStrategusStudy {
  id: string;
  studyId: string;
  analysisId?: string;
  analysisSpec: string;
  notebookName: string;
  mode: string;
  viewerCode?: string;
  createdAt: string;
  updatedAt: string;
  datasetId: string;
  tokenStudyCode: string | null;
}

export type StrategusResultViewerTemplateData = {
  filename: string;
  content: string;
};
