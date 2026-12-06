import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  Hash,
  MessageCircle,
  Paperclip,
  Plus,
  Reply,
  Send,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  formatJalaliDateTime,
  toPersianDigits,
  type Conversation,
  type Message,
  type UserPublic,
} from '../shared/workflow';
import { apiRequest } from '../utils/api';

interface MessengerColleague {
  id: number;
  fullName: string;
  username: string;
  department: string;
  role: string;
}

interface MessengerViewProps {
  user: UserPublic;
  token: string;
  conversations: Conversation[];
  onlineUserIds: number[];
  activeConvId: number | null;
  onSelectConv: (convId: number) => void;
  messagesByConv: Record<number, Message[]>;
  onMessagesLoaded: (convId: number, messages: Message[]) => void;
  onMessageSent: (message: Message) => void;
  onConversationsRefresh: () => void;
}

export const MessengerView: React.FC<MessengerViewProps> = ({
  user,
  token,
  conversations,
  onlineUserIds,
  activeConvId,
  onSelectConv,
  messagesByConv,
  onMessagesLoaded,
  onMessageSent,
  onConversationsRefresh,
}) => {
  const [colleagues, setColleagues] = useState<MessengerColleague[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [body, setBody] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  // Modals
  const [dmModalOpen, setDmModalOpen] = useState(false);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [groupType, setGroupType] = useState<'GROUP' | 'CHANNEL'>('GROUP');
  const [selectedMembers, setSelectedMembers] = useState<number[]>([]);
  const [manageMembersOpen, setManageMembersOpen] = useState(false);
  const [manageMemberIds, setManageMemberIds] = useState<number[]>([]);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const onlineSet = useMemo(() => new Set(onlineUserIds), [onlineUserIds]);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeConvId) || null,
    [conversations, activeConvId],
  );

  const messages = useMemo(
    () => (activeConvId ? messagesByConv[activeConvId] || [] : []),
    [messagesByConv, activeConvId],
  );

  useEffect(() => {
    apiRequest<{ users: MessengerColleague[] }>('/api/messenger/users', { token })
      .then((res) => setColleagues(res.users))
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!activeConvId) return;
    let active = true;
    setLoadingMsgs(true);
    setError('');
    apiRequest<{ messages: Message[] }>(`/api/messenger/conversations/${activeConvId}/messages`, {
      token,
    })
      .then((res) => {
        if (!active) return;
        onMessagesLoaded(activeConvId, res.messages);
        onConversationsRefresh();
      })
      .catch((err) => {
        if (active) setError((err as Error).message);
      })
      .finally(() => {
        if (active) setLoadingMsgs(false);
      });
    return () => {
      active = false;
    };
  }, [activeConvId, token]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeConvId]);

  const channels = useMemo(() => conversations.filter((c) => c.type === 'CHANNEL'), [conversations]);
  const groups = useMemo(() => conversations.filter((c) => c.type === 'GROUP'), [conversations]);
  const dms = useMemo(() => conversations.filter((c) => c.type === 'DM'), [conversations]);

  const canPostInActive = useMemo(() => {
    if (!activeConv) return false;
    if (activeConv.type !== 'CHANNEL') return true;
    if (user.role === 'ADMIN') return true;
    return activeConv.members.some((m) => m.userId === user.id && m.isChannelAdmin);
  }, [activeConv, user]);

  const canManageActiveMembers = useMemo(() => {
    if (!activeConv || activeConv.type === 'DM') return false;
    if (user.role === 'ADMIN' || activeConv.createdById === user.id) return true;
    return activeConv.members.some((m) => m.userId === user.id && m.isChannelAdmin);
  }, [activeConv, user]);

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConv || (!body.trim() && !attachment)) return;
    setSending(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('body', body.trim());
      if (replyTo) fd.append('replyToId', String(replyTo.id));
      if (attachment) fd.append('attachment', attachment);
      const res = await apiRequest<{ message: Message }>(
        `/api/messenger/conversations/${activeConv.id}/messages`,
        {
          method: 'POST',
          token,
          body: fd,
          isFormData: true,
        },
      );
      onMessageSent(res.message);
      setBody('');
      setAttachment(null);
      setReplyTo(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  async function handleStartDm(targetUserId: number) {
    try {
      const res = await apiRequest<{ conversation: Conversation }>('/api/messenger/conversations/dm', {
        method: 'POST',
        token,
        body: { targetUserId },
      });
      onConversationsRefresh();
      onSelectConv(res.conversation.id);
      setDmModalOpen(false);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!groupTitle.trim()) return;
    try {
      const res = await apiRequest<{ conversation: Conversation }>('/api/messenger/conversations/group', {
        method: 'POST',
        token,
        body: { title: groupTitle.trim(), type: groupType, memberIds: selectedMembers },
      });
      onConversationsRefresh();
      onSelectConv(res.conversation.id);
      setGroupModalOpen(false);
      setGroupTitle('');
      setSelectedMembers([]);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleSaveMembers(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConv) return;
    try {
      await apiRequest(`/api/messenger/conversations/${activeConv.id}/members`, {
        method: 'PUT',
        token,
        body: { memberIds: manageMemberIds },
      });
      onConversationsRefresh();
      setManageMembersOpen(false);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function isDmOtherOnline(conv: Conversation): boolean {
    if (conv.type !== 'DM') return false;
    const other = conv.members.find((m) => m.userId !== user.id);
    return other ? onlineSet.has(other.userId) : false;
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col md:flex-row h-[calc(100vh-8.5rem)] min-h-[580px]">
      {/* Conversations List Column */}
      <div className="w-full md:w-72 lg:w-80 border-b md:border-b-0 md:border-l border-slate-200 flex flex-col max-h-48 md:max-h-none shrink-0">
        <div className="p-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
          <h1 className="text-sm font-bold text-slate-900">پیام‌رسان سازمانی</h1>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDmModalOpen(true)}
              aria-label="گفتگوی خصوصی جدید"
              title="گفتگوی خصوصی جدید"
              className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded-lg cursor-pointer"
            >
              <MessageCircle className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setGroupType('GROUP');
                setSelectedMembers([]);
                setGroupModalOpen(true);
              }}
              aria-label="ایجاد گروه جدید"
              title="ایجاد گروه جدید"
              className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
          {/* Channels */}
          <div>
            <div className="px-2 mb-1.5 text-[11px] font-semibold text-slate-500">کانال‌ها</div>
            {channels.length === 0 ? (
              <div className="px-2 text-xs text-slate-400">کانالی موجود نیست</div>
            ) : (
              <div className="space-y-0.5">
                {channels.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectConv(c.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      activeConvId === c.id
                        ? 'bg-blue-50 text-blue-800'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0 truncate">
                      <Hash className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{c.title}</span>
                    </span>
                    {c.unreadCount > 0 && (
                      <span className="bg-blue-700 text-white text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded">
                        {toPersianDigits(c.unreadCount)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Groups */}
          <div>
            <div className="px-2 mb-1.5 text-[11px] font-semibold text-slate-500">گروه‌ها</div>
            {groups.length === 0 ? (
              <div className="px-2 text-xs text-slate-400">گروهی موجود نیست</div>
            ) : (
              <div className="space-y-0.5">
                {groups.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectConv(c.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      activeConvId === c.id
                        ? 'bg-blue-50 text-blue-800'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0 truncate">
                      <Users className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{c.title}</span>
                    </span>
                    {c.unreadCount > 0 && (
                      <span className="bg-blue-700 text-white text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded">
                        {toPersianDigits(c.unreadCount)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Direct Messages */}
          <div>
            <div className="px-2 mb-1.5 text-[11px] font-semibold text-slate-500">گفتگوهای خصوصی</div>
            {dms.length === 0 ? (
              <div className="px-2 text-xs text-slate-400">هنوز گفتگوی خصوصی ندارید</div>
            ) : (
              <div className="space-y-0.5">
                {dms.map((c) => {
                  const online = isDmOtherOnline(c);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onSelectConv(c.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        activeConvId === c.id
                          ? 'bg-blue-50 text-blue-800'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0 truncate">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            online ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                          title={online ? 'آنلاین' : 'آفلاین'}
                        />
                        <span className="truncate">{c.title}</span>
                      </span>
                      {c.unreadCount > 0 && (
                        <span className="bg-blue-700 text-white text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded">
                          {toPersianDigits(c.unreadCount)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Active Chat Thread */}
      <div className="flex-1 flex flex-col min-w-0 bg-slate-50/40">
        {!activeConv ? (
          <div className="flex-1 flex items-center justify-center p-6 text-sm text-slate-500">
            یک کانال، گروه یا گفتگوی خصوصی را از لیست انتخاب کنید.
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-900 truncate">{activeConv.title}</h2>
                  {activeConv.type === 'DM' && isDmOtherOnline(activeConv) && (
                    <span className="text-[11px] font-medium text-emerald-700">· آنلاین</span>
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {activeConv.type === 'CHANNEL'
                    ? `کانال اطلاع‌رسانی · ${toPersianDigits(activeConv.members.length)} عضو`
                    : activeConv.type === 'GROUP'
                      ? `گروه کاری · ${toPersianDigits(activeConv.members.length)} عضو`
                      : 'گفتگوی خصوصی ۱ به ۱'}
                </div>
              </div>

              {canManageActiveMembers && (
                <button
                  type="button"
                  onClick={() => {
                    setManageMemberIds(activeConv.members.map((m) => m.userId));
                    setManageMembersOpen(true);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>مدیریت اعضا</span>
                </button>
              )}
            </div>

            {error && (
              <div role="alert" className="mx-4 mt-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Messages Scroll Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {loadingMsgs ? (
                <div className="text-xs text-slate-500 text-center py-6">در حال دریافت پیام‌ها...</div>
              ) : messages.length === 0 ? (
                <div className="text-xs text-slate-500 text-center py-10">
                  هنوز پیامی در این گفتگو ثبت نشده است.
                </div>
              ) : (
                messages.map((msg) => {
                  const isMine = msg.senderId === user.id;
                  const isImage = msg.attachmentType?.startsWith('image/');
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isMine ? 'items-start' : 'items-end'}`}
                    >
                      <div
                        className={`max-w-[85%] sm:max-w-[70%] rounded-xl px-4 py-2.5 border ${
                          isMine
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-white text-slate-900 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-4 mb-1">
                          <span
                            className={`text-[11px] font-semibold ${
                              isMine ? 'text-blue-100' : 'text-slate-600'
                            }`}
                          >
                            {msg.senderName}
                          </span>
                          <button
                            type="button"
                            onClick={() => setReplyTo(msg)}
                            aria-label={`پاسخ به پیام ${msg.senderName}`}
                            className={`p-0.5 rounded opacity-70 hover:opacity-100 cursor-pointer ${
                              isMine ? 'text-blue-100' : 'text-slate-500'
                            }`}
                          >
                            <Reply className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {msg.replyToId && (
                          <div
                            className={`mb-2 px-2.5 py-1.5 rounded text-[11px] border ${
                              isMine
                                ? 'bg-blue-800/60 border-blue-500/40 text-blue-100'
                                : 'bg-slate-50 border-slate-200 text-slate-600'
                            }`}
                          >
                            <div className="font-semibold">{msg.replyToSenderName}</div>
                            <div className="truncate">{msg.replyToBody}</div>
                          </div>
                        )}

                        {msg.body && (
                          <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                            {msg.body}
                          </p>
                        )}

                        {msg.attachmentUrl && (
                          <div className="mt-2">
                            {isImage ? (
                              <a href={msg.attachmentUrl} target="_blank" rel="noreferrer">
                                <img
                                  src={msg.attachmentUrl}
                                  alt={msg.attachmentName || 'تصویر پیوست'}
                                  className="max-h-52 rounded-lg border border-black/10 object-cover"
                                />
                              </a>
                            ) : (
                              <a
                                href={msg.attachmentUrl}
                                download={msg.attachmentName || true}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium ${
                                  isMine
                                    ? 'bg-blue-800 text-white hover:bg-blue-900'
                                    : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                                }`}
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span className="truncate max-w-[180px]">
                                  {msg.attachmentName || 'دانلود فایل پیوست'}
                                </span>
                              </a>
                            )}
                          </div>
                        )}

                        <div
                          className={`text-[10px] tabular-nums mt-1.5 ${
                            isMine ? 'text-blue-200' : 'text-slate-400'
                          }`}
                        >
                          {formatJalaliDateTime(msg.createdAt)}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Composer */}
            <div className="bg-white border-t border-slate-200 p-3">
              {!canPostInActive ? (
                <div className="text-xs text-slate-500 text-center py-2">
                  این کانال فقط‌خواندنی است و فقط مدیران کانال امکان ارسال اطلاعیه دارند.
                </div>
              ) : (
                <form onSubmit={handleSendMessage} className="space-y-2">
                  {replyTo && (
                    <div className="px-3 py-1.5 bg-slate-100 rounded-lg flex items-center justify-between gap-2 text-xs">
                      <div className="truncate text-slate-700">
                        پاسخ به <span className="font-semibold">{replyTo.senderName}</span>: {replyTo.body}
                      </div>
                      <button
                        type="button"
                        onClick={() => setReplyTo(null)}
                        aria-label="لغو پاسخ"
                        className="text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {attachment && (
                    <div className="px-3 py-1.5 bg-blue-50 border border-blue-200 rounded-lg flex items-center justify-between gap-2 text-xs text-blue-800">
                      <span className="truncate">فایل انتخاب‌شده: {attachment.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setAttachment(null);
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }}
                        aria-label="حذف فایل پیوست"
                        className="cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="messenger-file"
                      aria-label="پیوست فایل"
                      title="پیوست فایل یا تصویر"
                      className="p-2.5 text-slate-600 hover:text-blue-700 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
                    >
                      <Paperclip className="w-4 h-4" />
                      <input
                        id="messenger-file"
                        ref={fileInputRef}
                        type="file"
                        className="hidden"
                        onChange={(e) => setAttachment(e.target.files?.[0] || null)}
                      />
                    </label>
                    <input
                      type="text"
                      aria-label="متن پیام"
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      placeholder="پیام خود را بنویسید..."
                      className="flex-1 min-w-0 px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="submit"
                      disabled={sending || (!body.trim() && !attachment)}
                      className="px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>ارسال</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </>
        )}
      </div>

      {/* Start DM Modal */}
      {dmModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div role="dialog" aria-modal="true" aria-label="شروع گفتگوی خصوصی" className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">شروع گفتگوی خصوصی با همکار</h3>
              <button type="button" onClick={() => setDmModalOpen(false)} aria-label="بستن" className="p-1 text-slate-500 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 max-h-80 overflow-y-auto space-y-1.5">
              {colleagues
                .filter((c) => c.id !== user.id)
                .map((c) => {
                  const online = onlineSet.has(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => void handleStartDm(c.id)}
                      className="w-full text-right px-3.5 py-2.5 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/50 flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className={`w-2.5 h-2.5 rounded-full ${online ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                        <div>
                          <div className="text-sm font-semibold text-slate-900">{c.fullName}</div>
                          <div className="text-xs text-slate-500">{c.department}</div>
                        </div>
                      </div>
                      <span className="text-xs text-blue-700 font-medium">شروع گفتگو</span>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Create Group / Channel Modal */}
      {groupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div role="dialog" aria-modal="true" aria-label="ایجاد گروه جدید" className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">ایجاد گروه یا کانال</h3>
              <button type="button" onClick={() => setGroupModalOpen(false)} aria-label="بستن" className="p-1 text-slate-500 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateGroup} className="p-5 space-y-4">
              {(user.role === 'ADMIN' || user.permissions.createOfficialChannels) && (
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input type="radio" checked={groupType === 'GROUP'} onChange={() => setGroupType('GROUP')} />
                    <span>گروه کاری</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input type="radio" checked={groupType === 'CHANNEL'} onChange={() => setGroupType('CHANNEL')} />
                    <span>کانال اطلاع‌رسانی</span>
                  </label>
                </div>
              )}
              <div>
                <label htmlFor="new-group-title" className="block text-xs font-medium text-slate-700 mb-1">
                  عنوان
                </label>
                <input
                  id="new-group-title"
                  type="text"
                  required
                  value={groupTitle}
                  onChange={(e) => setGroupTitle(e.target.value)}
                  placeholder="مثلاً: تیم فروش تهران"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <div className="text-xs font-medium text-slate-700 mb-1.5">انتخاب اعضا</div>
                <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1">
                  {colleagues
                    .filter((c) => c.id !== user.id)
                    .map((c) => (
                      <label key={c.id} className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 rounded text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedMembers.includes(c.id)}
                          onChange={(e) =>
                            setSelectedMembers((prev) =>
                              e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id),
                            )
                          }
                        />
                        <span className="font-medium text-slate-800">{c.fullName}</span>
                        <span className="text-slate-400">· {c.department}</span>
                      </label>
                    ))}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setGroupModalOpen(false)} className="px-3.5 py-2 text-xs bg-slate-100 rounded-lg cursor-pointer">
                  انصراف
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg cursor-pointer">
                  ایجاد
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage Members Modal */}
      {manageMembersOpen && activeConv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div role="dialog" aria-modal="true" aria-label="مدیریت اعضای گفتگو" className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">مدیریت اعضای «{activeConv.title}»</h3>
              <button type="button" onClick={() => setManageMembersOpen(false)} aria-label="بستن" className="p-1 text-slate-500 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveMembers} className="p-5 space-y-4">
              <div className="max-h-60 overflow-y-auto border border-slate-200 rounded-lg p-2 space-y-1">
                {colleagues.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 px-2 py-1.5 hover:bg-slate-50 rounded text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={manageMemberIds.includes(c.id)}
                      onChange={(e) =>
                        setManageMemberIds((prev) =>
                          e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id),
                        )
                      }
                    />
                    <span className="font-medium text-slate-800">{c.fullName}</span>
                    <span className="text-slate-400">· {c.department}</span>
                  </label>
                ))}
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setManageMembersOpen(false)} className="px-3.5 py-2 text-xs bg-slate-100 rounded-lg cursor-pointer">
                  انصراف
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg cursor-pointer">
                  ذخیره اعضا
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
