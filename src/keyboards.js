export const button = (text, payload) => ({ type: 'callback', text, payload });
export const mainMenu = [[button('📞 Контакты', 'm:contacts')], [button('❓ FAQ', 'm:faq')], [button('💬 Задать вопрос', 'm:question')]];
export const back = [[button('⬅️ В меню', 'menu')]];
