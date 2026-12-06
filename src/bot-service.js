import { mainMenu, back, button } from './keyboards.js';
import { sourceLine } from './content.js';
import { eventKey } from './database.js';
import { logError } from './logger.js';
import { QuestionAnswerer } from './question-answerer.js';

export class BotService {
  constructor(db, client, content, logger = logError, _schedule, miniAppBotUsername = '', answerer = new QuestionAnswerer(content)) {
    this.db = db; this.client = client; this.content = content; this.log = logger;
    this.miniAppBotUsername = miniAppBotUsername; this.answerer = answerer;
  }
  async show(id, text, buttons = back) {
    const previous = this.db.user(id).last_bot_message_id;
    let result;
    try { result = await this.client.sendMessage(id, text, buttons); }
    catch (error) { this.log('Failed to send message', error); throw error; }
    const mid = result?.message?.body?.mid;
    if (!mid) throw Object.assign(new Error('Missing message ID'), { code: 'INVALID_RESPONSE' });
    this.db.updateUser(id, { last_bot_message_id: String(mid) });
    // Delete only IDs obtained from our own successful sends, never user messages.
    // The state transition and successful replacement are independent of deletion.
    if (previous && previous !== String(mid)) {
      try { await this.client.deleteMessage(previous); }
      catch (error) { this.log('Failed to delete message', error); }
    }
  }
  async menu(user, prefix = '') {
    this.db.stopCalculatorInput(user.max_user_id);
    this.db.updateUser(user.max_user_id, { state: 'applicant_menu' });
    const app = this.miniAppBotUsername
      ? 'Открыть мини-приложение:\nhttps://max.ru/' + this.miniAppBotUsername + '?startapp'
      : 'Мини-приложение появится после подключения в настройках MAX.';
    return this.show(user.max_user_id, prefix + '🎓 UniBot — университет под рукой\n\nЗдесь можно найти контакты, прочитать FAQ и задать вопрос.\n\nРасписание, направления, калькулятор, профессии, стипендии и другие разделы — в мини-приложении.\n\n' + app, mainMenu);
  }
  start(id) { return this.menu(this.db.user(id)); }
  async handle(update) {
    if (!['message_created', 'message_callback', 'bot_started'].includes(update?.update_type)) return;
    const actor = update.callback?.user || update.message?.sender || update.user;
    if (!actor?.user_id || actor.is_bot) return;
    if (update.message?.recipient?.chat_type && update.message.recipient.chat_type !== 'dialog') return;
    const id = String(actor.user_id), user = this.db.user(id);
    if (update.update_type === 'bot_started') return this.start(id);
    if (update.update_type === 'message_callback') {
      const mid = update.message?.body?.mid;
      if (mid && user.last_bot_message_id && String(mid) !== user.last_bot_message_id) return;
      if (update.callback.callback_id) {
        try { await this.client.answerCallback(update.callback.callback_id); }
        catch (error) { this.log('Failed to answer callback', error); }
      }
      return this.callback(user, update.callback.payload);
    }
    const command = typeof update.message?.body?.text === 'string' ? update.message.body.text.trim() : '';
    if (/^\/start(?:@\w+)?(?:\s|$)/u.test(command) || command === '/menu' || command === '/cancel') return this.menu(user);
    if (command === '/group') return this.menu(user, 'Группу теперь можно изменить в разделе «Расписание» мини-приложения.\n\n');
    const key = eventKey(update), saved = this.db.questionByEvent(key);
    if (saved && saved.max_user_id === id) return this.answerQuestion(user, saved);
    if (user.state === 'waiting_for_question') {
      if (!command || command.length > 3000 || command.startsWith('/')) return this.show(id, 'Напишите вопрос текстом, от 1 до 3000 символов. /cancel — в меню.', back);
      this.db.saveQuestion(user, command, key);
      return this.answerQuestion(user, this.db.questionByEvent(key));
    }
    return this.menu(user);
  }
  async callback(user, payload) {
    const section = /^(?:m|a|f):(contacts|faq|question)(?::(\d{1,4}))?$/.exec(payload || '');
    if (section) {
      if (section[1] === 'question') return this.askQuestion(user);
      this.db.updateUser(user.max_user_id, { state: 'applicant_menu' });
      return this.information(user, section[1], Number(section[2] || 0));
    }
    return this.menu(user, /^[af]:/.test(payload || '') ? 'Этот раздел теперь в мини-приложении.\n\n' : '');
  }
  information(user, section, requestedPage) {
    const articles = [this.content.applicants[section], this.content.freshmen[section]];
    const pages = [];
    let page = section === 'faq' ? '❓ Ответы на частые вопросы' : '📞 Контакты университета';
    for (const [index, article] of articles.entries()) {
      for (const item of article.items) {
        let block = '\n\n' + (index ? 'Учёба' : 'Поступление') + ' · ' + item.title + '\n' + item.text + '\n' + sourceLine(item.source || article.source);
        while (block.length) {
          const size = Math.min(block.length, 3400 - page.length);
          page += block.slice(0, size); block = block.slice(size);
          if (page.length === 3400) { pages.push(page); page = ''; }
        }
      }
    }
    if (page) pages.push(page);
    const n = Math.min(requestedPage, pages.length - 1);
    const navigation = [];
    if (n > 0) navigation.push(button('← Назад', 'm:' + section + ':' + (n - 1)));
    if (n + 1 < pages.length) navigation.push(button('Далее →', 'm:' + section + ':' + (n + 1)));
    return this.show(user.max_user_id, pages[n] + (pages.length > 1 ? '\n\nСтраница ' + (n + 1) + '/' + pages.length : ''), [...(navigation.length ? [navigation] : []), ...back]);
  }
  async answerQuestion(user, question) {
    let text = question.answer;
    if (!text) {
      const result = await this.answerer.answer(question.text, user);
      text = result.text;
      // Persist before sending: retrying MAX delivery must not spend another model request.
      this.db.saveQuestionAnswer(question.id, text, result.status);
    }
    this.db.updateUser(user.max_user_id, { state: 'waiting_for_question' });
    return this.show(user.max_user_id, `${text}\n\nНапиши следующий вопрос с подробностями или нажми «В меню».`, back);
  }
  async askQuestion(user) {
    this.db.updateUser(user.max_user_id, { state: 'waiting_for_question' });
    const ai = this.answerer.apiKey ? '\nДля подготовки ответа текст вопроса и найденные материалы передаются в OpenRouter и выбранную модель.' : '';
    return this.show(user.max_user_id, `💬 Задай вопрос об университете своими словами (до 3000 символов).\n\nНапример: «Где заказать справку?» или «Какие условия социальной стипендии?»\n\nИщу в подключённых документах и материалах официального сайта, указываю источники и даты проверки. Если сведений мало — попрошу уточнить. Указывай филиал и учебный год, если это важно.\n\nВопрос и ответ сохраняются в UniBot.${ai}\nКаждый вопрос рассматривается отдельно — повторяй важные детали.\n/cancel — в меню.`, back);
  }
}
