import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Table,
  Typography,
  Tag,
  Button,
  Space,
  message,
  Badge,
  Tooltip,
  Layout,
  Menu,
  Modal,
} from 'antd';
import {
  DashboardOutlined,
  LogoutOutlined,
  PlusOutlined,
  EyeOutlined,
  ReloadOutlined,
  WarningOutlined,
  FileTextOutlined,
  BarChartOutlined,
  ArrowLeftOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import apiService from '../../service/apiService';
import TestDetailsModal from './TestDetailsModal';
import CreateTestModal from './CreateTestModal';
import StatisticsView from './StatisticsView';

const { Title, Text } = Typography;
const { Sider, Content } = Layout;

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

const AdminDashboard: React.FC = () => {
  const [tests, setTests] = useState<TestRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedToken, setSelectedToken] = useState<string | null>(null);
  const [detailsVisible, setDetailsVisible] = useState(false);
  const [createTestVisible, setCreateTestVisible] = useState(false);
  const [currentView, setCurrentView] = useState<'tests' | 'stats'>('tests');
  const [isTransitioning, setIsTransitioning] = useState(false);
  const navigate = useNavigate();
  const [logoutModalOPen, setLogoutModalOpen] = useState(false);

  // Check authentication
  useEffect(() => {
    const token = localStorage.getItem('jwt');
    if (!token) {
      message.warning('Please login to access admin panel');
      navigate('/admin/login');
      return;
    }

    // Check if token is expired
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      const exp = payload.exp * 1000;
      if (Date.now() >= exp) {
        message.error('Session expired. Please login again.');
        localStorage.removeItem('jwt');
        navigate('/admin/login');
      }
    } catch (error) {
      message.error('Invalid session. Please login again.');
      localStorage.removeItem('jwt');
      navigate('/admin/login');
    }
  }, [navigate]);

  // Fetch tests on mount
  useEffect(() => {
    fetchTests();
  }, []);

  // Auto-refresh every 30 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      fetchTests(true); // Silent refresh
    }, 30000);

    return () => clearInterval(interval);
  }, []);

  const fetchTests = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const response = await apiService.getAllTests();
      if (response.success) {
        setTests(response.tests);
      }
    } catch (error: any) {
      if (!silent) {
        message.error(error?.message || 'Failed to fetch tests');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const handleLogout = () => {
    setLogoutModalOpen(true);
  };

  const confirmLogout = () =>{
    localStorage.removeItem('jwt');
    message.success('Logged out successfully');
    navigate('/admin/login');
  }


  const handleViewChange = (view: 'tests' | 'stats') => {
    if (view === currentView) return;

    setIsTransitioning(true);
    setTimeout(() => {
      setCurrentView(view);
      setTimeout(() => {
        setIsTransitioning(false);
      }, 50);
    }, 300);
  };

  const handleViewDetails = (token: string) => {
    setSelectedToken(token);
    setDetailsVisible(true);
  };

  const getStatusTag = (record: TestRecord) => {
    // ✅ FIX: Use the canonical 'status' field from JSON config
    const status = record.status?.toLowerCase() || 'pending';

    switch (status) {
      case 'terminated':
        return <Tag color="red">Terminated</Tag>;
      case 'completed':
        return <Tag color="green">Completed</Tag>;
      case 'in_progress':
        return <Tag color="blue">In Progress</Tag>;
      case 'pending':
      default:
        return <Tag color="default">Pending</Tag>;
    }
  };

  const getStageInfo = (stage: number) => {
    const stages = {
      1: 'Entry Form',
      2: 'Calibration',
      3: 'Interview',
    };
    return stages[stage as keyof typeof stages] || 'Unknown';
  };

  const columns: ColumnsType<TestRecord> = [
    {
      title: 'Candidate',
      dataIndex: 'candidate_name',
      key: 'candidate_name',
      fixed: 'left',
      width: 180,
      render: (name: string, record: TestRecord) => (
        <div>
          <Text strong>{name}</Text>
          <br />
          <Text type="secondary" style={{ fontSize: '12px' }}>
            {record.email}
          </Text>
        </div>
      ),
    },
    {
      title: 'Role/Subject',
      dataIndex: 'role_subject',
      key: 'role_subject',
      width: 140,
      render: (role: string, record: TestRecord) => (
        <div>
          <Tag color="blue">{role}</Tag>
          <br />
          <Text type="secondary" style={{ fontSize: '11px' }}>
            {record.experience_level}
          </Text>
        </div>
      ),
    },
    {
      title: 'Status',
      key: 'status',
      width: 130,
      render: (_, record: TestRecord) => {
        const status = record.status?.toLowerCase() || 'pending';
        return (
          <div>
            {getStatusTag(record)}
            {status === 'in_progress' && (
              <div style={{ marginTop: 4 }}>
                <Text type="secondary" style={{ fontSize: '11px' }}>
                  Stage: {getStageInfo(record.current_stage)}
                </Text>
              </div>
            )}
          </div>
        );
      },
    },
    {
      title: 'Test Config',
      key: 'config',
      width: 140,
      render: (_, record: TestRecord) => (
        <Space direction="vertical" size={0}>
          <Text style={{ fontSize: '12px' }}>
            Questions: {record.num_questions}
          </Text>
          <Text style={{ fontSize: '12px' }}>
            Duration: {record.duration} min
          </Text>
          <Text style={{ fontSize: '12px' }}>
            Difficulty: {record.difficulty}
          </Text>
        </Space>
      ),
    },
    {
      title: 'Violations',
      dataIndex: 'violations_count',
      key: 'violations_count',
      width: 110,
      align: 'center',
      render: (count: number) => {
        if (count === 0) {
          return <Badge count={0} showZero style={{ backgroundColor: '#52c41a' }} />;
        }
        return (
          <Tooltip title={`${count} violation(s) detected`}>
            <Badge count={count} style={{ backgroundColor: count >= 3 ? '#f5222d' : '#faad14' }}>
              <WarningOutlined style={{ fontSize: 18, color: '#faad14' }} />
            </Badge>
          </Tooltip>
        );
      },
    },
    {
      title: 'Created At',
      dataIndex: 'created_at',
      key: 'created_at',
      width: 160,
      render: (date: string) => {
        const d = new Date(date);
        return (
          <div>
            <Text style={{ fontSize: '12px' }}>{d.toLocaleDateString()}</Text>
            <br />
            <Text type="secondary" style={{ fontSize: '11px' }}>
              {d.toLocaleTimeString()}
            </Text>
          </div>
        );
      },
    },
    {
      title: 'Actions',
      key: 'actions',
      fixed: 'right',
      width: 120,
      render: (_, record: TestRecord) => (
        <Button
          type="primary"
          icon={<EyeOutlined />}
          onClick={() => handleViewDetails(record.token)}
          size="small"
        >
          View Details
        </Button>
      ),
    },
  ];

  return (
    <Layout style={{ minHeight: '100vh' }}>
      {/* Sidebar */}
      <Sider width={200} style={{ background: '#fff' }}>
        <div
          style={{
            padding: '16px',
            textAlign: 'center',
            borderBottom: '1px solid #f0f0f0',
          }}
        >
          <Title level={4} style={{ margin: 0 }}>
            Admin Panel
          </Title>
        </div>
        <Menu
          mode="inline"
          selectedKeys={[currentView]}
          style={{ height: '100%', borderRight: 0 }}
          onClick={({ key }) => {
            if (key === 'logout') {
              handleLogout();
            } else if (key === 'tests' || key === 'stats') {
              handleViewChange(key as 'tests' | 'stats');
            }
          }}
          items={[
            {
              key: 'tests',
              icon: <FileTextOutlined />,
              label: 'Tests',
            },
            {
              key: 'stats',
              icon: <BarChartOutlined />,
              label: 'Statistics',
            },
            {
              key: 'logout',
              icon: <LogoutOutlined />,
              label: 'Logout',
              danger: true,
              style: { marginTop: 'auto' },
            },
          ]}
        />
      </Sider>

      {/* Main Content */}
      <Layout style={{ background: '#f5f5f5' }}>
        <Content style={{ margin: '24px' }}>
          {/* Header */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '16px',
              padding: '16px',
              background: '#fff',
            }}
          >
            <div>
              <Title level={3} style={{ margin: 0 }}>
                <DashboardOutlined /> Admin Dashboard
              </Title>
              <Text type="secondary">
                {currentView === 'tests'
                  ? 'Monitor and manage all proctored tests'
                  : 'View test statistics and analytics'}
              </Text>
            </div>

            <Space>
              {currentView === 'tests' && (
                <>
                  <Button
                    icon={<ReloadOutlined />}
                    onClick={() => fetchTests()}
                    loading={loading}
                  >
                    Refresh
                  </Button>
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    onClick={() => setCreateTestVisible(true)}
                  >
                    Create New Test
                  </Button>
                </>
              )}
              {currentView === 'stats' && (
                <>
                  <Button
                    icon={<ArrowLeftOutlined />}
                    onClick={() => handleViewChange('tests')}
                  >
                    Back to Tests
                  </Button>
                  <Button
                    icon={<ReloadOutlined />}
                    onClick={() => fetchTests()}
                    loading={loading}
                  >
                    Refresh Data
                  </Button>
                </>
              )}
            </Space>
          </div>

          {/* Content Area */}
          <div
            style={{
              background: '#fff',
              padding: '16px',
              opacity: isTransitioning ? 0 : 1,
              transition: 'opacity 0.3s ease-in-out',
            }}
          >
            {currentView === 'tests' ? (
              <Table
                columns={columns}
                dataSource={tests}
                rowKey="token"
                loading={loading}
                pagination={{
                  pageSize: 10,
                  showSizeChanger: true,
                  showTotal: (total) => `Total ${total} tests`,
                }}
                scroll={{ x: 1200 }}
                bordered
              />
            ) : (
              <StatisticsView tests={tests} />
            )}
          </div>
        </Content>
      </Layout>

      {/* Test Details Modal */}
      {selectedToken && (
        <TestDetailsModal
          visible={detailsVisible}
          token={selectedToken}
          onClose={() => {
            setDetailsVisible(false);
            setSelectedToken(null);
          }}
          onRefresh={() => fetchTests(true)}
        />
      )}

      {/* Create Test Modal */}
      <CreateTestModal
        visible={createTestVisible}
        onClose={() => setCreateTestVisible(false)}
        onSuccess={() => {
          fetchTests(true); // Just refresh the tests list, don't close modal
        }}
      />

      {/* Logout Confirmation Modal */}
      <Modal
        title="Confirm Logout"
        centered
        open={logoutModalOPen}
        onOk={() => {
          setLogoutModalOpen(false);
          confirmLogout();
        }}
        onCancel={() => setLogoutModalOpen(false)}
        okText="Yes, Logout"
        cancelText="Cancel"
        okButtonProps={{ danger: true }}
      >
        <p>Do you really want to logout?</p>
        <p>You will need to login again to access the admin panel.</p>
      </Modal>
    </Layout>
  );
};

export default AdminDashboard;
