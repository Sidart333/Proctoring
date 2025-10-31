import React from 'react';
import { Card, Row, Col, Statistic, Typography, Progress, Space, Tag } from 'antd';
import {
  FileTextOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  StopOutlined,
  WarningOutlined,
  UserOutlined,
  TrophyOutlined,
} from '@ant-design/icons';

const { Title, Text } = Typography;

interface TestRecord {
  token: string;
  candidate_name: string;
  email: string;
  phone: string;
  role_subject: string;
  difficulty: string;
  experience_level: string;
  duration: number;
  num_questions: number;
  created_at: string;
  status: string;
  has_started: boolean;
  violations_count: number;
  current_stage: number;
  terminated: boolean;
  completed: boolean;
}

interface StatisticsViewProps {
  tests: TestRecord[];
}

const StatisticsView: React.FC<StatisticsViewProps> = ({ tests }) => {
  // Calculate statistics
  const totalTests = tests.length;
  const completedTests = tests.filter((t) => t.status?.toLowerCase() === 'completed').length;
  const inProgressTests = tests.filter((t) => t.status?.toLowerCase() === 'in_progress').length;
  const pendingTests = tests.filter((t) => t.status?.toLowerCase() === 'pending').length;
  const terminatedTests = tests.filter((t) => t.status?.toLowerCase() === 'terminated').length;

  const totalViolations = tests.reduce((sum, t) => sum + (t.violations_count || 0), 0);
  const testsWithViolations = tests.filter((t) => t.violations_count > 0).length;
  const avgViolations = totalTests > 0 ? (totalViolations / totalTests).toFixed(2) : '0';

  const completionRate = totalTests > 0 ? ((completedTests / totalTests) * 100).toFixed(1) : '0';
  const terminationRate = totalTests > 0 ? ((terminatedTests / totalTests) * 100).toFixed(1) : '0';

  // Group by role/subject
  const roleStats = tests.reduce((acc, test) => {
    const role = test.role_subject || 'Unknown';
    acc[role] = (acc[role] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  // Group by difficulty
  const difficultyStats = tests.reduce((acc, test) => {
    const difficulty = test.difficulty || 'Unknown';
    acc[difficulty] = (acc[difficulty] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  // Group by experience level
  const experienceStats = tests.reduce((acc, test) => {
    const level = test.experience_level || 'Unknown';
    acc[level] = (acc[level] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  const getDifficultyColor = (difficulty: string) => {
    switch (difficulty.toLowerCase()) {
      case 'easy':
        return '#52c41a';
      case 'medium':
        return '#faad14';
      case 'hard':
        return '#f5222d';
      default:
        return '#d9d9d9';
    }
  };

  const getExperienceColor = (level: string) => {
    switch (level.toLowerCase()) {
      case 'junior':
        return '#1890ff';
      case 'mid':
        return '#722ed1';
      case 'senior':
        return '#eb2f96';
      default:
        return '#d9d9d9';
    }
  };

  return (
    <div>
      <Title level={3} style={{ marginBottom: '24px' }}>
        Test Statistics Overview
      </Title>

      {/* Summary Cards */}
      <Row gutter={[16, 16]} style={{ marginBottom: '24px' }}>
        <Col xs={24} sm={12} md={6}>
          <Card>
            <Statistic
              title="Total Tests"
              value={totalTests}
              prefix={<FileTextOutlined />}
              valueStyle={{ color: '#1890ff' }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Card>
            <Statistic
              title="Completed"
              value={completedTests}
              prefix={<CheckCircleOutlined />}
              valueStyle={{ color: '#52c41a' }}
            />
            <Progress
              percent={parseFloat(completionRate)}
              size="small"
              status="success"
              showInfo={false}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Card>
            <Statistic
              title="In Progress"
              value={inProgressTests}
              prefix={<ClockCircleOutlined />}
              valueStyle={{ color: '#faad14' }}
            />
          </Card>
        </Col>
        <Col xs={24} sm={12} md={6}>
          <Card>
            <Statistic
              title="Terminated"
              value={terminatedTests}
              prefix={<StopOutlined />}
              valueStyle={{ color: '#f5222d' }}
            />
            <Progress
              percent={parseFloat(terminationRate)}
              size="small"
              status="exception"
              showInfo={false}
            />
          </Card>
        </Col>
      </Row>

      {/* Violations Statistics */}
      <Row gutter={[16, 16]} style={{ marginBottom: '24px' }}>
        <Col xs={24} md={8}>
          <Card title={<Space><WarningOutlined />Total Violations</Space>}>
            <Statistic
              value={totalViolations}
              valueStyle={{ color: '#faad14' }}
            />
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card title={<Space><WarningOutlined />Tests with Violations</Space>}>
            <Statistic
              value={testsWithViolations}
              suffix={`/ ${totalTests}`}
              valueStyle={{ color: '#f5222d' }}
            />
            {totalTests > 0 && (
              <Progress
                percent={parseFloat(((testsWithViolations / totalTests) * 100).toFixed(1))}
                size="small"
                status="normal"
              />
            )}
          </Card>
        </Col>
        <Col xs={24} md={8}>
          <Card title={<Space><WarningOutlined />Average Violations</Space>}>
            <Statistic
              value={avgViolations}
              suffix="per test"
              valueStyle={{ color: '#722ed1' }}
            />
          </Card>
        </Col>
      </Row>

      {/* Distribution Charts */}
      <Row gutter={[16, 16]}>
        {/* Tests by Role/Subject */}
        <Col xs={24} lg={8}>
          <Card title={<Space><TrophyOutlined />Tests by Role/Subject</Space>}>
            <Space direction="vertical" style={{ width: '100%' }} size="middle">
              {Object.entries(roleStats)
                .sort(([, a], [, b]) => b - a)
                .map(([role, count]) => (
                  <div key={role} style={{ width: '100%' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <Text>{role}</Text>
                      <Text strong>{count}</Text>
                    </div>
                    <Progress
                      percent={totalTests > 0 ? (count / totalTests) * 100 : 0}
                      showInfo={false}
                      strokeColor="#1890ff"
                    />
                  </div>
                ))}
              {Object.keys(roleStats).length === 0 && (
                <Text type="secondary">No data available</Text>
              )}
            </Space>
          </Card>
        </Col>

        {/* Tests by Difficulty */}
        <Col xs={24} lg={8}>
          <Card title={<Space><FileTextOutlined />Tests by Difficulty</Space>}>
            <Space direction="vertical" style={{ width: '100%' }} size="middle">
              {Object.entries(difficultyStats)
                .sort(([, a], [, b]) => b - a)
                .map(([difficulty, count]) => (
                  <div key={difficulty} style={{ width: '100%' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <Space>
                        <Tag color={getDifficultyColor(difficulty)}>
                          {difficulty.charAt(0).toUpperCase() + difficulty.slice(1)}
                        </Tag>
                      </Space>
                      <Text strong>{count}</Text>
                    </div>
                    <Progress
                      percent={totalTests > 0 ? (count / totalTests) * 100 : 0}
                      showInfo={false}
                      strokeColor={getDifficultyColor(difficulty)}
                    />
                  </div>
                ))}
              {Object.keys(difficultyStats).length === 0 && (
                <Text type="secondary">No data available</Text>
              )}
            </Space>
          </Card>
        </Col>

        {/* Tests by Experience Level */}
        <Col xs={24} lg={8}>
          <Card title={<Space><UserOutlined />Tests by Experience Level</Space>}>
            <Space direction="vertical" style={{ width: '100%' }} size="middle">
              {Object.entries(experienceStats)
                .sort(([, a], [, b]) => b - a)
                .map(([level, count]) => (
                  <div key={level} style={{ width: '100%' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <Space>
                        <Tag color={getExperienceColor(level)}>
                          {level.charAt(0).toUpperCase() + level.slice(1)}
                        </Tag>
                      </Space>
                      <Text strong>{count}</Text>
                    </div>
                    <Progress
                      percent={totalTests > 0 ? (count / totalTests) * 100 : 0}
                      showInfo={false}
                      strokeColor={getExperienceColor(level)}
                    />
                  </div>
                ))}
              {Object.keys(experienceStats).length === 0 && (
                <Text type="secondary">No data available</Text>
              )}
            </Space>
          </Card>
        </Col>
      </Row>

      {/* Status Summary */}
      <Row gutter={[16, 16]} style={{ marginTop: '24px' }}>
        <Col span={24}>
          <Card title="Test Status Summary">
            <Row gutter={16}>
              <Col xs={12} sm={6}>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '32px', fontWeight: 'bold', color: '#d9d9d9' }}>
                    {pendingTests}
                  </div>
                  <Text type="secondary">Pending</Text>
                </div>
              </Col>
              <Col xs={12} sm={6}>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '32px', fontWeight: 'bold', color: '#faad14' }}>
                    {inProgressTests}
                  </div>
                  <Text type="secondary">In Progress</Text>
                </div>
              </Col>
              <Col xs={12} sm={6}>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '32px', fontWeight: 'bold', color: '#52c41a' }}>
                    {completedTests}
                  </div>
                  <Text type="secondary">Completed</Text>
                </div>
              </Col>
              <Col xs={12} sm={6}>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '32px', fontWeight: 'bold', color: '#f5222d' }}>
                    {terminatedTests}
                  </div>
                  <Text type="secondary">Terminated</Text>
                </div>
              </Col>
            </Row>
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default StatisticsView;
