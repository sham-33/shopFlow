{{- define "shopflow-service.name" -}}
{{- required "name is required" .Values.name -}}
{{- end -}}

{{/* Labels of everything in the release. */}}
{{- define "shopflow-service.commonLabels" -}}
app.kubernetes.io/name: {{ include "shopflow-service.name" . }}
app.kubernetes.io/part-of: shopflow
app.kubernetes.io/version: {{ .Values.image.tag | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
{{- end -}}

{{/* The service's own pods, never the migration Job's. */}}
{{- define "shopflow-service.selectorLabels" -}}
app.kubernetes.io/name: {{ include "shopflow-service.name" . }}
app.kubernetes.io/component: server
{{- end -}}

{{- define "shopflow-service.labels" -}}
{{ include "shopflow-service.commonLabels" . }}
app.kubernetes.io/component: server
{{- end -}}

{{- define "shopflow-service.image" -}}
{{ required "image.repository is required" .Values.image.repository }}:{{ required "image.tag is required" .Values.image.tag }}
{{- end -}}

{{/* The database user and password, read from the Secret. */}}
{{- define "shopflow-service.databaseEnv" -}}
- name: TYPEORM_USERNAME
  valueFrom:
    secretKeyRef:
      name: {{ .Values.database.secretName }}
      key: {{ .Values.database.usernameKey }}
- name: TYPEORM_PASSWORD
  valueFrom:
    secretKeyRef:
      name: {{ .Values.database.secretName }}
      key: {{ .Values.database.passwordKey }}
{{- end -}}

{{/* The image's node user (uid 1000), never root. */}}
{{- define "shopflow-service.podSecurityContext" -}}
runAsNonRoot: true
runAsUser: 1000
runAsGroup: 1000
fsGroup: 1000
seccompProfile:
  type: RuntimeDefault
{{- end -}}

{{- define "shopflow-service.containerSecurityContext" -}}
allowPrivilegeEscalation: false
readOnlyRootFilesystem: true
capabilities:
  drop: [ALL]
{{- end -}}
