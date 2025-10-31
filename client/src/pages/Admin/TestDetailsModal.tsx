import React, { useState, useEffect } from 'react';
import {
  Modal,
  Tabs,
  Descriptions,
  Card,
  Typography,
  Space,
  Tag,
  Divider,
  List,
  Image,
  Spin,
  message,
  Empty,
  Rate,
  Timeline,
  Alert,
  Row,
  Col,
} from 'antd';
import {
  UserOutlined,
  FileTextOutlined,
  WarningOutlined,
  CameraOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
} from '@ant-design/icons';
import apiService from '../../service/apiService';

const { Title, Text, Paragraph } = Typography;
const { TabPane } = Tabs;

interface TestDetailsModalProps {
  visible: boolean;
  token: string;
  onClose: () => void;
  onRefresh?: () => void;
}

interface TestDetails {
  config: any;
  state: any;
  violations: any[];
  interview_data: any;
  snapshots: any[];
}

const TestDetailsModal: React.FC<TestDetailsModalProps> = ({
  visible,
  token,
  onClose,
  onRefresh,
}) => {
  const [loading, setLoading] = useState(false);
  const [details, setDetails] = useState<TestDetails | null>(null);

  useEffect(() => {
    if (visible && token) {
      fetchDetails();
    }
  }, [visible, token]);

  const fetchDetails = async () => {
    setLoading(true);
    try {
      const response = await apiService.getTestDetails(token);
      if (response.success) {
        setDetails(response);
      }
    } catch (error: any) {
      message.error(error?.message || 'Failed to fetch test details');
    } finally {
      setLoading(false);
    }
  };

  const getStatusTag = () => {
    if (!details) return null;
    const { config } = details;
    const status = config.status?.toLowerCase() || 'pending';

    switch (status) {
      case 'terminated':
        return <Tag color="red" icon={<CloseCircleOutlined />}>Terminated</Tag>;
      case 'completed':
        return <Tag color="green" icon={<CheckCircleOutlined />}>Completed</Tag>;
      case 'in_progress':
        return <Tag color="blue" icon={<ClockCircleOutlined />}>In Progress</Tag>;
      case 'pending':
      default:
        return <Tag color="default" icon={<ClockCircleOutlined />}>Pending</Tag>;
    }
  };

  const renderCandidateInfo = () => {
    if (!details) return null;
    const { config } = details;

    return (
      <Card title={<><UserOutlined /> Candidate Information</>} style={{ marginBottom: 16 }}>
        <Descriptions bordered column={2}>
          <Descriptions.Item label="Name">{config.candidate_name}</Descriptions.Item>
          <Descriptions.Item label="Email">{config.email}</Descriptions.Item>
          <Descriptions.Item label="Phone">{config.phone}</Descriptions.Item>
          <Descriptions.Item label="Experience Level">
            <Tag color="blue">{config.experience_level}</Tag>
          </Descriptions.Item>
          <Descriptions.Item label="Role/Subject">
            <Tag color="purple">{config.role_subject}</Tag>
          </Descriptions.Item>
          <Descriptions.Item label="Difficulty">
            <Tag color="orange">{config.difficulty}</Tag>
          </Descriptions.Item>
          <Descriptions.Item label="Duration">{config.duration} minutes</Descriptions.Item>
          <Descriptions.Item label="Questions">{config.num_questions}</Descriptions.Item>
          <Descriptions.Item label="Created At">
            {new Date(config.created_at).toLocaleString()}
          </Descriptions.Item>
          <Descriptions.Item label="Status">{getStatusTag()}</Descriptions.Item>
        </Descriptions>
      </Card>
    );
  };

  const renderInterviewData = () => {
    if (!details) return null;
    const { interview_data } = details;

    if (!interview_data) {
      return (
        <Empty
          description="Interview not started yet"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      );
    }

    const { interview_data: data } = interview_data;
    const { questions, answers, ratings, summary } = data || {};

    return (
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        {/* Summary Card */}
        {summary && (
          <Card
            title={<><CheckCircleOutlined /> Interview Summary</>}
            style={{ background: '#f6ffed', borderColor: '#b7eb8f' }}
          >
            <Row gutter={16}>
              <Col span={24}>
                <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                  <div>
                    <Text strong style={{ fontSize: 16 }}>
                      Average Rating:{' '}
                      <Rate
                        disabled
                        value={summary.average_rating}
                        allowHalf
                        style={{ fontSize: 18 }}
                      />
                      <Text style={{ marginLeft: 8, fontSize: 16, color: '#0070FF' }}>
                        {summary.average_rating} / 5
                      </Text>
                    </Text>
                  </div>

                  {summary.overall_feedback && (
                    <div>
                      <Text strong>Overall Feedback:</Text>
                      <Paragraph style={{ marginTop: 8, fontSize: 14 }}>
                        {summary.overall_feedback}
                      </Paragraph>
                    </div>
                  )}

                  <Row gutter={16}>
                    <Col span={12}>
                      <Text strong style={{ color: '#52c41a' }}>Strengths:</Text>
                      <ul style={{ marginTop: 8 }}>
                        {summary.strengths?.map((strength: string, index: number) => (
                          <li key={index}>
                            <Text>{strength}</Text>
                          </li>
                        ))}
                      </ul>
                    </Col>
                    <Col span={12}>
                      <Text strong style={{ color: '#faad14' }}>Areas for Improvement:</Text>
                      <ul style={{ marginTop: 8 }}>
                        {summary.areas_for_improvement?.map((area: string, index: number) => (
                          <li key={index}>
                            <Text>{area}</Text>
                          </li>
                        ))}
                      </ul>
                    </Col>
                  </Row>
                </Space>
              </Col>
            </Row>
          </Card>
        )}

        {/* Questions and Answers */}
        <Card title={<><FileTextOutlined /> Questions & Answers</>}>
          {questions && answers && questions.length > 0 ? (
            <Timeline>
              {questions.map((question: string, index: number) => {
                const answer = answers[index] || 'No answer provided';
                const rating = ratings?.[index] ?? 'N/A';

                return (
                  <Timeline.Item
                    key={index}
                    dot={
                      <div
                        style={{
                          background: '#0070FF',
                          borderRadius: '50%',
                          width: 28,
                          height: 28,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'white',
                          fontWeight: 'bold',
                        }}
                      >
                        {index + 1}
                      </div>
                    }
                  >
                    <Card
                      size="small"
                      style={{
                        marginBottom: 16,
                        borderLeft: '3px solid #0070FF',
                      }}
                    >
                      <Space direction="vertical" size="small" style={{ width: '100%' }}>
                        <div>
                          <Text strong style={{ color: '#0070FF' }}>
                            Question {index + 1}:
                          </Text>
                          <Paragraph style={{ marginTop: 8, fontSize: 14 }}>
                            {question}
                          </Paragraph>
                        </div>

                        <Divider style={{ margin: '8px 0' }} />

                        <div>
                          <Text strong style={{ color: '#52c41a' }}>
                            Answer:
                          </Text>
                          <Paragraph
                            style={{
                              marginTop: 8,
                              fontSize: 14,
                              background: '#f6ffed',
                              padding: '12px',
                              borderRadius: '6px',
                              borderLeft: '3px solid #52c41a',
                            }}
                          >
                            {answer}
                          </Paragraph>
                        </div>

                        <div>
                          <Text strong>Rating: </Text>
                          <Rate
                            disabled
                            value={typeof rating === 'number' ? rating : 0}
                            style={{ fontSize: 16 }}
                          />
                          <Text style={{ marginLeft: 8, fontSize: 14 }}>
                            {rating} / 5
                          </Text>
                        </div>
                      </Space>
                    </Card>
                  </Timeline.Item>
                );
              })}
            </Timeline>
          ) : (
            <Empty description="No interview questions answered yet" />
          )}
        </Card>
      </Space>
    );
  };

  const renderViolations = () => {
    if (!details) return null;
    const { violations } = details;

    if (!violations || violations.length === 0) {
      return (
        <Alert
          message="No Violations Detected"
          description="The candidate has not violated any proctoring rules."
          type="success"
          showIcon
          icon={<CheckCircleOutlined />}
        />
      );
    }

    return (
      <Card title={<><WarningOutlined /> Proctoring Violations</>}>
        <List
          dataSource={violations}
          renderItem={(violation: any, index: number) => (
            <List.Item>
              <Card
                size="small"
                style={{
                  width: '100%',
                  borderLeft: '3px solid #faad14',
                  background: '#fffbe6',
                }}
              >
                <Space direction="vertical" size="small" style={{ width: '100%' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Text strong style={{ color: '#faad14' }}>
                      Violation #{index + 1}
                    </Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {new Date(violation.timestamp).toLocaleString()}
                    </Text>
                  </div>
                  <div>
                    <Tag color="orange">{violation.type}</Tag>
                  </div>
                  {violation.details && (
                    <Text style={{ fontSize: 13 }}>{violation.details}</Text>
                  )}
                </Space>
              </Card>
            </List.Item>
          )}
        />
      </Card>
    );
  };

  const renderSnapshots = () => {
    if (!details) return null;
    const { snapshots, config } = details;

    if (!snapshots || snapshots.length === 0) {
      return (
        <Empty
          description="No snapshots captured"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      );
    }

    const candidateName = config.candidate_name.replace(/[^a-z0-9_-\s]/gi, '').replace(/\s+/g, '_').toLowerCase();

    return (
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <Card title={<><CameraOutlined /> Baseline Image</>}>
          {snapshots.find((s: any) => s.type === 'baseline') ? (
            <Image.PreviewGroup>
              {snapshots
                .filter((s: any) => s.type === 'baseline')
                .map((snapshot: any, index: number) => (
                  <Image
                    key={index}
                    width={200}
                    src={apiService.getSnapshotUrl(candidateName, snapshot.filename)}
                    alt="Baseline"
                    style={{ margin: 8 }}
                  />
                ))}
            </Image.PreviewGroup>
          ) : (
            <Text type="secondary">No baseline image captured</Text>
          )}
        </Card>

        <Card title={<><WarningOutlined /> Violation Snapshots</>}>
          {snapshots.filter((s: any) => s.type === 'violation').length > 0 ? (
            <Image.PreviewGroup>
              <Row gutter={[16, 16]}>
                {snapshots
                  .filter((s: any) => s.type === 'violation')
                  .map((snapshot: any, index: number) => (
                    <Col key={index} xs={24} sm={12} md={8} lg={6}>
                      <Card
                        size="small"
                        cover={
                          <Image
                            src={apiService.getSnapshotUrl(candidateName, snapshot.filename)}
                            alt={`Violation ${index + 1}`}
                          />
                        }
                      >
                        <Text style={{ fontSize: 12 }}>
                          Snapshot #{index + 1}
                        </Text>
                      </Card>
                    </Col>
                  ))}
              </Row>
            </Image.PreviewGroup>
          ) : (
            <Text type="secondary">No violation snapshots captured</Text>
          )}
        </Card>
      </Space>
    );
  };

  return (
    <Modal
      title={
        <Space>
          <FileTextOutlined />
          <span>Test Details</span>
          {details && getStatusTag()}
        </Space>
      }
      open={visible}
      onCancel={onClose}
      width={1000}
      footer={null}
      style={{ top: 20 }}
    >
      {loading ? (
        <div style={{ textAlign: 'center', padding: '40px 0' }}>
          <Spin size="large" />
        </div>
      ) : details ? (
        <Tabs defaultActiveKey="1">
          <TabPane tab={<span><UserOutlined /> Overview</span>} key="1">
            {renderCandidateInfo()}
          </TabPane>
          <TabPane tab={<span><FileTextOutlined /> Interview</span>} key="2">
            {renderInterviewData()}
          </TabPane>
          <TabPane
            tab={
              <span>
                <WarningOutlined />
                Violations
                {details.violations.length > 0 && (
                  <Tag color="orange" style={{ marginLeft: 8 }}>
                    {details.violations.length}
                  </Tag>
                )}
              </span>
            }
            key="3"
          >
            {renderViolations()}
          </TabPane>
          <TabPane tab={<span><CameraOutlined /> Snapshots</span>} key="4">
            {renderSnapshots()}
          </TabPane>
        </Tabs>
      ) : (
        <Empty description="No data available" />
      )}
    </Modal>
  );
};

export default TestDetailsModal;
