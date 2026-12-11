// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Moodle is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with Moodle.  If not, see <http://www.gnu.org/licenses/>.

/**
 *  Component representing a card in a kanbanlearning board.
 *
 * @module     mod_kanbanlearning/card
 * @copyright  2024 ISB Bayern
 * @author     Stefan Hanauska <stefan.hanauska@csg-in.de>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
import {DragDrop} from 'core/reactive';
import selectors from 'mod_kanbanlearning/selectors';
import exporter from 'mod_kanbanlearning/exporter';
import {alert, exception as displayException, saveCancel} from 'core/notification';
import ModalForm from 'core_form/modalform';
import ModalEvents from 'core/modal_events';
import * as Str from 'core/str';
import {get_string as getString} from 'core/str';
import Templates from 'core/templates';
import kanbanlearningComponent from 'mod_kanbanlearning/kanbanlearningcomponent';
import Log from 'core/log';

/**
 * Component representing a card in a kanbanlearning board.
 */
export default class extends kanbanlearningComponent {
    /**
     * For relative time helper.
     */
    _units = {
        year: 24 * 60 * 60 * 1000 * 365,
        month: 24 * 60 * 60 * 1000 * 365 / 12,
        day: 24 * 60 * 60 * 1000,
        hour: 60 * 60 * 1000,
        minute: 60 * 1000,
        second: 1000
    };

    /**
     * Function to initialize component, called by mustache template.
     * @param {*} target The id of the HTMLElement to attach to
     * @returns {BaseComponent} New component attached to the HTMLElement represented by target
     */
    static init(target) {
        let element = document.getElementById(target);
        return new this({
            element: element,
        });
    }

    /**
     * Called after the component was created.
     */
    create() {
        this.id = this.element.dataset.id;
        this.element.__modkanbanlearningCardComponent = this;
    }

    /**
     * Watchers for this component.
     * @returns {array} All watchers for this component
     */
    getWatchers() {
        return [
            {watch: `cards[${this.id}]:updated`, handler: this._cardUpdated},
            {watch: `cards[${this.id}]:deleted`, handler: this._cardDeleted},
            {watch: `discussions:created`, handler: this._discussionUpdated},
            {watch: `discussions:updated`, handler: this._discussionUpdated},
            {watch: `discussions:deleted`, handler: this._discussionUpdated},
            {watch: `history:created`, handler: this._historyUpdated},
            {watch: `history:updated`, handler: this._historyUpdated},
            {watch: `history:deleted`, handler: this._historyUpdated},
        ];
    }

    /**
     * Called once when state is ready (also if component is registered after initial state was set), attaching event
     * isteners and initializing drag and drop.
     * @param {*} state The initial state
     */
    stateReady(state) {
        // Get language for relative time formatting.
        let lang = 'en';
        if (state.common.lang !== undefined) {
            lang = state.common.lang;
        }
        // The property state.common.lang contains the locale extracted from the currently used moodle language pack.
        // This should be a real locale and thus suitable for RelativeTimeFormat, for edge cases however we are
        // using a fallback locale here.
        try {
            this.rtf = new Intl.RelativeTimeFormat(lang, {numeric: 'auto'});
        } catch (e) {
            // Fallback if there is no valid lang found.
            this.rtf = new Intl.RelativeTimeFormat('en', {numeric: 'auto'});
        }

        this.addEventListener(
            this.getElement(selectors.DELETECARD, this.id),
            'click',
            this._removeConfirm
        );
        this.addEventListener(
            this.getElement(selectors.ADDCARD, this.id),
            'click',
            this._addCard
        );
        this.addEventListener(
            this.getElement(selectors.COMPLETE, this.id),
            'click',
            this._completeCard
        );
        this.addEventListener(
            this.getElement(selectors.UNCOMPLETE, this.id),
            'click',
            this._uncompleteCard
        );
        this.addEventListener(
            this.getElement(selectors.ASSIGNSELF, this.id),
            'click',
            this._assignSelf
        );
        this.addEventListener(
            this.getElement(selectors.UNASSIGNSELF, this.id),
            'click',
            this._unassignSelf
        );
        this.addEventListener(
            this.getElement(selectors.EDITDETAILS, this.id),
            'click',
            this._editDetails
        );
        this.addEventListener(this.getElement(selectors.APPROVALSEALTOGGLE, this.id), 'click', this._toggleApprovalSealPicker);
        this.element.querySelectorAll(selectors.APPROVALSEAL).forEach((element) => {
            this.addEventListener(element, 'click', this._setApprovalSeal);
        });
        this.addEventListener(this.getElement(selectors.APPROVALSEALREMOVE, this.id), 'click', this._setApprovalSeal);
        this.addEventListener(
            this.getElement(selectors.DISCUSSIONMODALTRIGGER),
            'click',
            this._updateDiscussion
        );
        this.addEventListener(
            this.getElement(selectors.DISCUSSIONSHOW, this.id),
            'click',
            this._updateDiscussion
        );
        this.addEventListener(
            this.getElement(selectors.DISCUSSIONSEND),
            'click',
            this._sendMessage
        );
        this.addEventListener(
            this.getElement(selectors.HISTORYMODALTRIGGER),
            'click',
            this._updateHistory
        );
        this.addEventListener(
            this.getElement(selectors.MOVEMODALTRIGGER),
            'click',
            this._showMoveModal
        );
        this.addEventListener(
            this.getElement(selectors.PUSHCARD),
            'click',
            this._pushCardConfirm
        );
        this.addEventListener(
            this.getElement(selectors.DUPLICATE),
            'click',
            this._duplicateCard
        );
        this.addEventListener(
            this.getElement(selectors.DETAILBUTTON),
            'click',
            this._showDetailsModal
        );
        this.draggable = false;
        // Keep the drag image anchored to the point where the user grabbed the card.
        this.relativeDrag = true;
        this.dragdrop = new DragDrop(this);
        this.checkEditing(state);
        this.boardid = state.board.id;
        this.cmid = state.common.id;
        this.userid = state.board.userid;
        this.groupid = state.board.groupid;
        this._dueDateFormat();
        this._renderAssigneeSummary();
        this._updateCompletionIndicatorTooltip();
        this._syncFooterLayoutState();
    }

    /**
     * Show modal to move a column.
     */
    _showMoveModal() {
        let data = exporter.exportStateForTemplate(this.reactive.state);
        data.cardid = this.id;
        data.kanbanlearningcolumn = this.reactive.state.cards.get(this.id).kanbanlearning_column;
        Str.get_strings([
            {key: 'movecard', component: 'mod_kanbanlearning'},
            {key: 'move', component: 'core'},
        ]).then((strings) => {
            return saveCancel(
                strings[0],
                Templates.render('mod_kanbanlearning/movemodal', data),
                strings[1],
                () => {
                    let column = document.querySelector(selectors.MOVECARDCOLUMN + `[data-id="${this.id}"]`).value;
                    let aftercard = document.querySelector(selectors.MOVECARDAFTERCARD + `[data-id="${this.id}"]`).value;
                    this.reactive.dispatch('moveCard', this.id, column, aftercard);
                }
            );
        }).catch((error) => Log.debug(error));
    }

    /**
     * Show modal with card details.
     * @param {*} event Click event.
     */
    _showDetailsModal(event) {
        let id = this.id;
        if (event.target.dataset.id !== undefined) {
            id = event.target.dataset.id;
        }

        let data = exporter.exportCard(this.reactive.state, id);
        let title = this.reactive.state.common.usenumbers ? '#' + data.number + ' ' + data.title : data.title;

        alert(
            title,
            Templates.render('mod_kanbanlearning/descriptionmodal', data),
            getString('close', 'form')
        ).then((modal) => {
            modal.modal[0].addEventListener(ModalEvents.bodyRendered, () => {
                document.querySelectorAll(selectors.CARDNUMBER).forEach((el) => {
                    this.removeEventListener(el, 'click', this._clickDetailsButton);
                    this.addEventListener(el, 'click', this._clickDetailsButton);
                });
            });
            return true;
        }).catch((error) => Log.debug(error));
    }

    /**
     * Simulate click on details button.
     * @param {*} event Click event.
     */
    _clickDetailsButton(event) {
        document.querySelector(
            selectors.CARD + `[data-number="${event.target.dataset.id}"]` + ' ' + selectors.DETAILBUTTON
        ).click();
    }

    /**
     * Display confirmation modal for pushing a card.
     * @param {*} event
     */
    _pushCardConfirm(event) {
        Str.get_strings([
            {key: 'pushcard', component: 'mod_kanbanlearning'},
            {key: 'pushcardconfirm', component: 'mod_kanbanlearning'},
            {key: 'copy', component: 'core'},
        ]).then((strings) => {
            return saveCancel(
                strings[0],
                strings[1],
                strings[2],
                () => {
                    this._pushCard(event);
                }
            );
        }).catch((error) => Log.debug(error));
    }

    /**
     * Display confirmation modal for deleting a card.
     * @param {*} event
     */
    _removeConfirm(event) {
        Str.get_strings([
            {key: 'deletecard', component: 'mod_kanbanlearning'},
            {key: 'deletecardconfirm', component: 'mod_kanbanlearning'},
            {key: 'delete', component: 'core'},
        ]).then((strings) => {
            return saveCancel(
                strings[0],
                strings[1],
                strings[2],
                () => {
                    this._removeCard(event);
                }
            );
        }).catch((error) => Log.debug(error));
    }

    /**
     * Display confirmation modal for deleting a discussion message.
     * @param {*} event
     */
    _removeMessageConfirm(event) {
        Str.get_strings([
            {key: 'deletemessage', component: 'mod_kanbanlearning'},
            {key: 'deletemessageconfirm', component: 'mod_kanbanlearning'},
            {key: 'delete', component: 'core'},
        ]).then((strings) => {
            return saveCancel(
                strings[0],
                strings[1],
                strings[2],
                () => {
                    this._removeMessage(event);
                }
            );
        }).catch((error) => Log.debug(error));
    }

    /**
     * Dispatch event to add a message to discussion.
     */
    async _sendMessage() {
        let el = this.getElement(selectors.DISCUSSIONINPUT);
        let message = el.value.trim();
        if (message != '') {
            // Optimistic UI: show discussion indicator immediately.
            const statecard = this.reactive?.state?.cards?.get(this.id);
            if (statecard && !statecard.discussion) {
                this._applyOptimisticCardPatch({
                    id: this.id,
                    discussion: 1,
                });
            }
            const original = el.value;
            el.value = '';
            try {
                await Promise.resolve(this.reactive.dispatch('sendDiscussionMessage', this.id, message));
                await Promise.resolve(this.reactive.dispatch('getDiscussionUpdates', this.id));
            } catch (e) {
                el.value = original;
                displayException(e);
            }
        }
    }

    /**
     * Dispatch event to update the discussion data.
     */
    _updateDiscussion() {
        const modal = this.getElement(selectors.DISCUSSIONMODAL);
        modal.classList.add('mod_kanbanlearning_loading');
        Promise.resolve(this.reactive.dispatch('getDiscussionUpdates', this.id))
            .then(() => modal.classList.remove('mod_kanbanlearning_loading'))
            .catch((error) => {
                modal.classList.remove('mod_kanbanlearning_loading');
                displayException(error);
            });
    }

    /**
     * Called when discussion was updated.
     */
    async _discussionUpdated() {
        let data = {
            discussions: exporter.exportDiscussion(this.reactive.state, this.id)
        };
        Templates.renderForPromise('mod_kanbanlearning/discussionmessages', data).then(({html}) => {
            this.getElement(selectors.DISCUSSION, this.id).innerHTML = html;
            this.getElement(selectors.DISCUSSIONMODAL, this.id).classList.remove('mod_kanbanlearning_loading');
            let el = this.getElement(selectors.DISCUSSIONMESSAGES);
            // Scroll down to latest message.
            el.scrollTop = el.scrollHeight;
            data.discussions.forEach((d) => {
                if (d.candelete) {
                    this.addEventListener(this.getElement(selectors.DELETEMESSAGE, d.id), 'click', this._removeMessageConfirm);
                }
            });
            this.getElement(selectors.DISCUSSION).querySelectorAll(selectors.CARDNUMBER).forEach((el) => {
                this.removeEventListener(el, 'click', this._clickDetailsButton);
                this.addEventListener(el, 'click', this._clickDetailsButton);
            });
            return true;
        }).catch((error) => displayException(error));
    }

    /**
     * Dispatch event to update the history data.
     */
    _updateHistory() {
        this.getElement(selectors.HISTORYMODAL).classList.add('mod_kanbanlearning_loading');
        this.reactive.dispatch('getHistoryUpdates', this.id);
    }

    /**
     * Called when history was updated.
     */
    async _historyUpdated() {
        let data = {
            historyitems: exporter.exportHistory(this.reactive.state, this.id)
        };
        Templates.renderForPromise('mod_kanbanlearning/historyitems', data).then(({html}) => {
            this.getElement(selectors.HISTORY, this.id).innerHTML = html;
            this.getElement(selectors.HISTORYMODAL).classList.remove('mod_kanbanlearning_loading');
            // Scroll down to latest history item.
            let el = this.getElement(selectors.HISTORYITEMS);
            el.scrollTop = el.scrollHeight;
            return true;
        }).catch((error) => displayException(error));
    }

    /**
     * Dispatch event to assign the current user to the card.
     * @param {*} event
     */
    _assignSelf(event) {
        let target = event.target.closest(selectors.ASSIGNSELF);
        let data = Object.assign({}, target.dataset);
        const statecard = this.reactive?.state?.cards?.get(data.id);
        const userid = String(this.reactive?.state?.board?.userid || this.userid || '');
        if (statecard && userid) {
            const assignees = Array.isArray(statecard.assignees) ? [...statecard.assignees] : [];
            const alreadyassigned = assignees.some((id) => String(id) === userid);
            if (!alreadyassigned) {
                assignees.push(parseInt(userid, 10));
                this._applyOptimisticCardPatch({
                    id: data.id,
                    assignees: assignees,
                    selfassigned: true,
                });
            }
        }
        this.reactive.dispatch('assignUser', data.id);
    }

    /**
     * Dispatch event to add a card after this card.
     * @param {*} event
     */
    _addCard(event) {
        document.activeElement.blur();
        let target = event.target.closest(selectors.ADDCARD);
        let data = Object.assign({}, target.dataset);
        this.reactive.dispatch('addCard', data.columnid, data.id);
    }

    /**
     * Called when card is updated.
     * @param {*} param0
     */
    // This method coordinates several independent card updates from one event.
    // eslint-disable-next-line complexity
    async _cardUpdated({element}) {
        if (this.getElement().querySelector('.mod_kanbanlearning_card_title_editor')) {
            // Keep non-title UI in sync even while the title editor is active.
            this._updateApprovalSealAvailability(element);
            return;
        }
        const card = this.getElement();
        // Card was moved to another column. Move the element to new card (right position is handled by column component).
        if (card.dataset.columnid != element.kanbanlearning_column) {
            const col = document.querySelector(selectors.COLUMNINNER + '[data-id="' + element.kanbanlearning_column + '"]');
            col.appendChild(card);
            this.getElement(selectors.ADDCARD, this.id).setAttribute('data-columnid', element.kanbanlearning_column);
            card.setAttribute('data-columnid', element.kanbanlearning_column);
        }
        const assignees = this.getElement(selectors.ASSIGNEES, this.id);
        const assignedUsers = this.getElements(selectors.ASSIGNEDUSER, this.id);
        const userids = [...assignedUsers].map(v => {
            return v.dataset.userid;
        });
        // Update assignees.
        if (element.assignees !== undefined) {
            const additional = element.assignees.filter(x => !userids.includes(x));
            // Remove all elements that represent users that are no longer assigned to this card.
            if (assignedUsers !== null) {
                assignedUsers.forEach(assignedUser => {
                    if (!element.assignees.includes(assignedUser.dataset.userid)) {
                        assignedUser.parentNode.removeChild(assignedUser);
                    }
                });
            }
            this.toggleClass(element.assignees.length == 0, 'mod_kanbanlearning_unassigned');
            // Add new assignees.
            if (element.assignees.length > 0) {
                additional.forEach(async user => {
                    let userdata = this.reactive.state.users.get(user);
                    let data = Object.assign({cardid: element.id}, userdata);
                    data = Object.assign(data, exporter.exportCapabilities(this.reactive.state));
                    Templates.renderForPromise('mod_kanbanlearning/user', data).then(({html, js}) => {
                        Templates.appendNodeContents(assignees, html, js);
                        this._renderAssigneeSummary();
                        return true;
                    }).catch((error) => displayException(error));
                });
            }
            this._renderAssigneeSummary();
        }
        const assigneesRow = this.getElement().querySelector('.mod_kanbanlearning_card_assignees_row');
        if (assigneesRow) {
            const hasassignees = element.assignees !== undefined ?
                element.assignees.length > 0 :
                this.getElements(selectors.ASSIGNEDUSER, this.id).length > 0;
            assigneesRow.classList.toggle('has-assignees', hasassignees);
        }
        if (element.selfassigned !== undefined) {
            this.toggleClass(element.selfassigned, 'mod_kanbanlearning_selfassigned');
        }
        // Set card completion state.
        if (element.completed !== undefined) {
            this.toggleClass(element.completed == 1, 'mod_kanbanlearning_closed');
        }
        if (element.completedat !== undefined) {
            this.getElement().setAttribute('data-completedat', element.completedat);
        }
        if (element.approval_seal !== undefined) {
            this._renderApprovalSeal(element.approval_seal, element.approval_seal_label);
        }
        this._updateApprovalSealAvailability(element);
        this._updateCompletionIndicatorTooltip();
        // Update title (also in modals).
        if (element.title !== undefined) {
            const cardelement = this.getElement();
            const pendingtitlesave = cardelement.dataset.titleSavePending === '1';
            // For Moodle inplace editing title is once needed plain and once with html entities encoded.
            // This avoids double encoding of html entities as the value of "data-value" is exactly what is shown
            // in the input field when clicking on the inplace editable.
            let doc = new DOMParser().parseFromString(element.title, 'text/html');
            const incomingtitleplain = doc.documentElement.textContent || '';
            if (pendingtitlesave) {
                const expectedtitle = cardelement.dataset.titleSaveExpected || '';
                if (incomingtitleplain !== expectedtitle) {
                    // Ignore stale title update while local title save is pending.
                    return;
                }
                // Keep the pending marker until the inplace-editable save promise resolves.
                // A matching optimistic update is not proof that the server has saved the title.
            }
            const lockuntilraw = cardelement.dataset.titleLockUntil || '0';
            const lockuntil = parseInt(lockuntilraw, 10) || 0;
            const lockvalue = cardelement.dataset.titleLockValue || '';
            if (lockuntil > Date.now()) {
                if (lockvalue && incomingtitleplain !== lockvalue) {
                    // Ignore stale updates during short post-save lock window.
                    return;
                }
            } else {
                delete cardelement.dataset.titleLockUntil;
                delete cardelement.dataset.titleLockValue;
            }
        this.getElement(selectors.INPLACEEDITABLE).setAttribute('data-value', incomingtitleplain);
        this.getElement(selectors.INPLACEEDITABLE).querySelector('a').innerHTML = element.title;
        this.getElement(selectors.DISCUSSIONMODALTITLE).textContent = incomingtitleplain;
    }
        const hasstyleupdate = element.options !== undefined || element.background !== undefined;
        const hascontentupdate = element.description !== undefined || element.attachments !== undefined;
        const currenthasdescription = this.getElement().classList.contains('mod_kanbanlearning_hasdescription');
        const currenthasattachment = this.getElement().classList.contains('mod_kanbanlearning_hasattachment');
        const currenthasdiscussion = this.getElement().classList.contains('mod_kanbanlearning_hasdiscussion');

        if (element.hasdescription !== undefined) {
            const nexthasdescription = Boolean(element.hasdescription);
            const preservetransientdescriptiondrop = hasstyleupdate &&
                !hascontentupdate &&
                currenthasdescription &&
                !nexthasdescription;
            if (!preservetransientdescriptiondrop) {
                this.toggleClass(nexthasdescription, 'mod_kanbanlearning_hasdescription');
            }
        }
        if (element.hasattachment !== undefined) {
            const nexthasattachment = Boolean(element.hasattachment);
            const preservetransientattachmentdrop = hasstyleupdate &&
                !hascontentupdate &&
                currenthasattachment &&
                !nexthasattachment;
            if (!preservetransientattachmentdrop) {
                this.toggleClass(nexthasattachment, 'mod_kanbanlearning_hasattachment');
            }
        }
        // Update due date.
        if (element.duedate !== undefined) {
            this.getElement(selectors.DUEDATE).setAttribute('data-date', element.duedate);
            this._dueDateFormat();
        }
        if (element.discussion !== undefined) {
            const nexthasdiscussion = Boolean(element.discussion);
            const preservetransientdiscussiondrop = hasstyleupdate &&
                currenthasdiscussion &&
                !nexthasdiscussion;
            if (!preservetransientdiscussiondrop) {
                this.toggleClass(nexthasdiscussion, 'mod_kanbanlearning_hasdiscussion');
            }
        }
        // Only option for now is background color.
        if (element.options !== undefined) {
            let options = JSON.parse(element.options);
            if (options.background === undefined) {
                if (element.background === undefined) {
                    this.getElement().removeAttribute('style');
                } else {
                    this.getElement().setAttribute('style', 'background-color: ' + element.background);
                }
            } else {
                this.getElement().setAttribute('style', 'background-color: ' + options.background);
            }
        } else if (element.background !== undefined) {
            this.getElement().setAttribute('style', 'background-color: ' + element.background);
        }
        const metaRow = this.getElement().querySelector('.mod_kanbanlearning_card_meta_row');
        if (metaRow) {
            const duedate = Number(this.getElement(selectors.DUEDATE).dataset.date);
            metaRow.classList.toggle(
                'has-meta',
                duedate > 0 ||
                this.getElement().classList.contains('mod_kanbanlearning_closed') ||
                this.getElement().classList.contains('mod_kanbanlearning_hasdiscussion') ||
                this.getElement().classList.contains('mod_kanbanlearning_hasdescription') ||
                this.getElement().classList.contains('mod_kanbanlearning_hasattachment')
            );
        }
        this._syncFooterLayoutState();
        // Enable/disable dragging and inplace editing (e.g. if user is not assigned to the card anymore).
        this.checkEditing();
    }

    /**
     * Delete this card.
     */
    _cardDeleted() {
        this.destroy();
    }

    /**
     * Dispatch event to remove this card.
     * @param {*} event
     */
    _removeCard(event) {
        let target = event.target.closest(selectors.DELETECARD);
        let data = Object.assign({}, target.dataset);
        this.reactive.dispatch('deleteCard', data.id);
    }

    /**
     * Dispatch event to push this card.
     * @param {*} event
     */
    _pushCard(event) {
        let target = event.target.closest(selectors.PUSHCARD);
        let data = Object.assign({}, target.dataset);
        this.reactive.dispatch('pushCard', data.id);
    }

    /**
     * Dispatch event to remove this card.
     * @param {*} event
     */
    _removeMessage(event) {
        let target = event.target.closest(selectors.DELETEMESSAGE);
        let data = Object.assign({}, target.dataset);
        this.reactive.dispatch('deleteMessage', data.id);
    }

    /**
     * Dispatch event to complete this card.
     * @param {*} event
     */
    _completeCard(event) {
        let target = event.target.closest(selectors.COMPLETE);
        let data = Object.assign({}, target.dataset);
        this.reactive.dispatch('completeCard', data.id)
            .then(() => this._updateApprovalSealAvailability())
            .catch(displayException);
    }

    /**
     * Dispatch event to complete this card.
     * @param {*} event
     */
    _uncompleteCard(event) {
        let target = event.target.closest(selectors.UNCOMPLETE);
        let data = Object.assign({}, target.dataset);
        this.reactive.dispatch('uncompleteCard', data.id)
            .then(() => this._updateApprovalSealAvailability())
            .catch(displayException);
    }

    /**
     * Toggle the compact approval seal picker.
     * @param {Event} event Click event.
     */
    _toggleApprovalSealPicker(event) {
        event.preventDefault();
        event.stopPropagation();
        const picker = this.getElement().querySelector('.mod_kanbanlearning_approval_seal_picker');
        if (picker) {
            const isOpen = picker.getAttribute('aria-hidden') !== 'true';
            this._setApprovalSealPickerOpen(picker, !isOpen);
        }
    }

    /**
     * Set the compact approval seal picker visibility and accessibility state.
     * @param {HTMLElement} picker Picker element.
     * @param {boolean} isOpen Whether the picker is open.
     */
    _setApprovalSealPickerOpen(picker, isOpen) {
        const currentlyOpen = picker.getAttribute('aria-hidden') !== 'true';
        const previousAnimation = picker.__modKanbanApprovalSealAnimation;
        if (currentlyOpen === isOpen && !previousAnimation) {
            return;
        }

        const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        picker.classList.toggle('mod_kanbanlearning_approval_seal_picker_reduced_motion', prefersReducedMotion);
        const computedStyle = window.getComputedStyle(picker);
        const startFrame = prefersReducedMotion ?
            {opacity: computedStyle.opacity} :
            {
                opacity: computedStyle.opacity,
                maxHeight: computedStyle.maxHeight,
                paddingTop: computedStyle.paddingTop,
                paddingBottom: computedStyle.paddingBottom,
                transform: computedStyle.transform,
            };
        previousAnimation?.cancel();

        if (isOpen) {
            picker.classList.add('is-open');
        }
        picker.setAttribute('aria-hidden', String(!isOpen));
        if (isOpen) {
            picker.removeAttribute('inert');
        } else {
            picker.setAttribute('inert', '');
        }
        picker.querySelectorAll('button:not([hidden])').forEach((button) => {
            button.tabIndex = isOpen ? 0 : -1;
        });
        const trigger = this.getElement(selectors.APPROVALSEALTOGGLE, this.id);
        trigger?.setAttribute('aria-expanded', String(isOpen));

        if (typeof picker.animate !== 'function') {
            picker.classList.toggle('is-open', isOpen);
            picker.__modKanbanApprovalSealAnimation = null;
            return;
        }

        const endFrame = prefersReducedMotion ?
            {opacity: isOpen ? 1 : 0} :
            {
                opacity: isOpen ? 1 : 0,
                maxHeight: isOpen ? '4rem' : '0px',
                paddingTop: isOpen ? '.35rem' : '0px',
                paddingBottom: isOpen ? '.35rem' : '0px',
                transform: isOpen ? 'translateY(0px)' : 'translateY(-4px)',
            };
        const duration = prefersReducedMotion ? 100 : 120;
        const easing = prefersReducedMotion || isOpen ? 'ease-out' : 'ease-in';
        const animation = picker.animate([startFrame, endFrame], {
            duration: duration,
            easing: easing,
            fill: 'both',
        });
        picker.__modKanbanApprovalSealAnimation = animation;
        animation.onfinish = () => {
            if (picker.__modKanbanApprovalSealAnimation !== animation) {
                return;
            }
            picker.classList.toggle('is-open', isOpen);
            picker.__modKanbanApprovalSealAnimation = null;
            animation.cancel();
        };
    }

    /**
     * Send the selected approval seal to Moodle.
     * @param {Event} event Click event.
     */
    _setApprovalSeal(event) {
        event.preventDefault();
        event.stopPropagation();
        const target = event.target.closest('[data-action="approval_seal"], [data-action="remove_approval_seal"]');
        if (!target) {
            return;
        }
        const seal = target.dataset.action === 'remove_approval_seal' ? '' : target.dataset.seal;
        const update = this.reactive.dispatch('setApprovalSeal', this.id, seal);
        const picker = this.getElement().querySelector('.mod_kanbanlearning_approval_seal_picker');
        if (picker) {
            this._setApprovalSealPickerOpen(picker, false);
            if (event.detail === 0) {
                // The reactive update can re-render the card and discard focus; restore it after the update completes.
                Promise.resolve(update)
                    .then(() => this.getElement(selectors.APPROVALSEALTOGGLE, this.id)?.focus())
                    .catch(displayException);
            }
        }
    }

    /**
     * Render the unobtrusive card-top seal from its stable semantic key.
     * @param {string} seal Seal key.
     * @param {string} labeltext Localized accessible label.
     */
    _renderApprovalSeal(seal, labeltext = '') {
        const card = this.getElement();
        const existing = card.querySelector('.mod_kanbanlearning_approval_seal');
        const definition = {
            approved: ['✅', labeltext || card.querySelector('[data-seal="approved"]')?.title || 'Approved'],
            highlight: ['⭐', labeltext || card.querySelector('[data-seal="highlight"]')?.title || 'Highlight'],
            reflect: ['🤔', labeltext || card.querySelector('[data-seal="reflect"]')?.title || 'Worth reflecting on'],
            clap: ['👏', labeltext || card.querySelector('[data-seal="clap"]')?.title || 'Good work'],
        }[seal];
        if (!definition) {
            existing?.remove();
        } else if (existing) {
            existing.textContent = definition[0];
            existing.title = definition[1];
            existing.setAttribute('aria-label', definition[1]);
        } else {
            const badge = document.createElement('span');
            badge.className = 'mod_kanbanlearning_approval_seal';
            badge.setAttribute('role', 'img');
            badge.textContent = definition[0];
            badge.title = definition[1];
            badge.setAttribute('aria-label', definition[1]);
            card.querySelector('.mod_kanbanlearning_card_number')?.after(badge);
        }
        const menu = card.querySelector('[data-action="toggle_approval_seal"]');
        if (menu) {
            menu.dataset.currentSeal = seal;
            const label = menu.querySelector('.mod_kanbanlearning_approval_seal_action_label');
            if (label) {
                label.textContent = seal ? menu.dataset.changeLabel : menu.dataset.applyLabel;
            }
            const removebutton = card.querySelector('.mod_kanbanlearning_approval_seal_remove');
            if (removebutton) {
                removebutton.hidden = !seal;
            }
        }
    }

    /**
     * Keep the seal menu limited to cards completed in the configured completion column.
     * @param {Object} update Card update.
     */
    _updateApprovalSealAvailability(update = {}) {
        const state = this.reactive?.state;
        const cardstate = Object.assign({}, state?.cards?.get(this.id), update);
        const common = state?.common || {};
        const capability = this.reactive?.state?.capabilities?.get('manageapprovalseals')?.value;
        const available = Boolean(common.approval_seals) && Boolean(capability) && Boolean(cardstate.completed) &&
            String(cardstate.kanbanlearning_column) === String(common.approvalcompletioncolumn);
        const menu = this.getElement().querySelector('.mod_kanbanlearning_approval_seal_menu');
        if (menu) {
            menu.hidden = !available;
            if (!available) {
                const picker = menu.querySelector('.mod_kanbanlearning_approval_seal_picker');
                if (picker) {
                    this._setApprovalSealPickerOpen(picker, false);
                }
            }
        }
        const seal = this.getElement().querySelector('.mod_kanbanlearning_approval_seal');
        if (seal) {
            seal.hidden = Number(common.approval_seals) === 0 || !cardstate.completed ||
                String(cardstate.kanbanlearning_column) !== String(common.approvalcompletioncolumn);
        }
    }

    /**
     * Remove all subcomponents dependencies.
     */
    destroy() {
        if (this.dragdrop !== undefined) {
            this.dragdrop.unregister();
        }
    }

    /**
     * Get the draggable data of this component.
     * @returns {object}
     */
    getDraggableData() {
        return {
            id: this.id,
            type: 'card',
        };
    }

    /**
     * Conditionally enable / disable dragging and inplace editing.
     * @param {*} state
     */
    checkEditing(state) {
        if (state === undefined) {
            state = this.reactive.stateManager.state;
        }
        if (state.cards.get(this.id).canedit) {
            this.draggable = true;
            this.dragdrop.setDraggable(true);
        } else {
            this.draggable = false;
            this.dragdrop.setDraggable(false);
        }
        if (state.cards.get(this.id).completed != 1 && state.cards.get(this.id).canedit) {
            this.getElement(selectors.INPLACEEDITABLE).setAttribute('data-inplaceeditable', '1');
        } else {
            this.getElement(selectors.INPLACEEDITABLE).removeAttribute('data-inplaceeditable');
        }

        this.toggleClass(state.cards.get(this.id).canedit, 'mod_kanbanlearning_canedit');
    }

    /**
     * Dispatch event to unassign the current user.
     * @param {*} event
     */
    _unassignSelf(event) {
        let target = event.target.closest(selectors.UNASSIGNSELF);
        let data = Object.assign({}, target.dataset);
        const statecard = this.reactive?.state?.cards?.get(data.id);
        const userid = String(this.reactive?.state?.board?.userid || this.userid || '');
        if (statecard && userid) {
            const assignees = Array.isArray(statecard.assignees) ? [...statecard.assignees] : [];
            const updatedassignees = assignees.filter((id) => String(id) !== userid);
            this._applyOptimisticCardPatch({
                id: data.id,
                assignees: updatedassignees,
                selfassigned: false,
            });
        }
        this.reactive.dispatch('unassignUser', data.id);
    }

    /**
     * Apply a local optimistic card patch before backend confirmation.
     * @param {Object} fields
     */
    _applyOptimisticCardPatch(fields) {
        if (!this.reactive || !this.reactive.stateManager || !fields || fields.id === undefined) {
            return;
        }
        const existing = this.reactive?.state?.cards?.get(fields.id);
        if (!existing) {
            return;
        }
        if (fields.title !== undefined || fields.assignees !== undefined || fields.selfassigned !== undefined) {
            this._markLocalCardUpdate();
        }
        // Inline title editing updates the DOM immediately, while its save request may still be pending.
        // Keep that visible title in state so an unrelated optimistic update cannot render a stale value.
        const titlelink = this.getElement(selectors.INPLACEEDITABLE, this.id)?.querySelector('a');
        if (titlelink) {
            const titletext = document.createElement('span');
            titletext.textContent = titlelink.textContent;
            fields = Object.assign({}, fields, {title: titletext.innerHTML});
        }
        this.reactive.stateManager.processUpdates([{
            name: 'cards',
            action: 'update',
            fields: fields,
        }]);
    }

    /**
     * Sync a locally saved title into reactive state and invalidate older polling responses.
     * @param {string} title Plain-text card title.
     */
    syncTitleState(title) {
        if (!this.reactive || !this.reactive.stateManager) {
            return;
        }
        const titletext = document.createElement('span');
        titletext.textContent = title;
        this._markLocalCardUpdate();
        this.reactive.stateManager.processUpdates([{
            name: 'cards',
            action: 'update',
            fields: {
                id: this.id,
                title: titletext.innerHTML,
            },
        }]);
    }

    /**
     * Record a local card change so an older live-update response can be ignored.
     */
    _markLocalCardUpdate() {
        const statemanager = this.reactive?.stateManager;
        if (statemanager) {
            statemanager.localCardUpdateRevision = (statemanager.localCardUpdateRevision || 0) + 1;
        }
    }

    /**
     * Render compact assignee list: show first two users, then "and more X" with hover.
     */
    _renderAssigneeSummary() {
        const container = this.getElement(selectors.ASSIGNEES, this.id);
        if (!container) {
            return;
        }
        container.classList.remove('mod_kanbanlearning_assignees_enhanced');
        container.querySelectorAll('.mod_kanbanlearning_assignee_summary').forEach((node) => node.remove());
        const assignees = Array.from(container.querySelectorAll(selectors.ASSIGNEDUSER));
        this.getElement().classList.toggle('mod_kanbanlearning_assignees_multi', assignees.length > 1);
        this.getElement().classList.toggle('mod_kanbanlearning_assignees_has_summary', assignees.length > 2);
        assignees.forEach((node) => node.classList.remove('mod_kanbanlearning_assigned_user_hidden'));
        if (assignees.length <= 2) {
            container.classList.add('mod_kanbanlearning_assignees_enhanced');
            return;
        }

        const hidden = assignees.slice(2);
        hidden.forEach((node) => node.classList.add('mod_kanbanlearning_assigned_user_hidden'));

        const hiddennames = hidden
            .map((node) => node.getAttribute('title') ||
                node.querySelector('.mod_kanbanlearning_assigned_user_name')?.textContent || '')
            .map((name) => name.trim())
            .filter((name) => name.length > 0);

        const rawlabel = (container.dataset.moreLabel || '').trim();
        const morelabel = (!rawlabel || rawlabel.startsWith('[[') || rawlabel.toLowerCase() === 'and more') ? 'e mais' : rawlabel;
        const summary = document.createElement('div');
        summary.className = 'mod_kanbanlearning_assigned_user mod_kanbanlearning_assignee_summary';
        summary.setAttribute('tabindex', '0');

        const icon = document.createElement('span');
        icon.className = 'mod_kanbanlearning_assigned_user_icon';
        icon.innerHTML = '<i class="icon fa fa-user fa-fw" aria-hidden="true"></i>';

        const name = document.createElement('span');
        name.className = 'mod_kanbanlearning_assigned_user_name';
        name.textContent = `${morelabel} ${hidden.length}`;

        summary.appendChild(icon);
        summary.appendChild(name);
        if (hiddennames.length > 0) {
            summary.setAttribute('title', hiddennames.join('\n'));
        }
        container.appendChild(summary);
        container.classList.add('mod_kanbanlearning_assignees_enhanced');
    }

    /**
     * Keep footer layout compact when card has assignee and meta icons but no due date.
     */
    _syncFooterLayoutState() {
        const card = this.getElement();
        if (!card) {
            return;
        }
        const assigneesrow = card.querySelector('.mod_kanbanlearning_card_assignees_row');
        const metarow = card.querySelector('.mod_kanbanlearning_card_meta_row');
        if (!assigneesrow || !metarow) {
            return;
        }
        const hasassignees = assigneesrow.classList.contains('has-assignees');
        const hasmeta = metarow.classList.contains('has-meta');
        const hasduedate = card.classList.contains('mod_kanbanlearning_hasduedate');
        const isclosed = card.classList.contains('mod_kanbanlearning_closed');
        card.classList.toggle('mod_kanbanlearning_footer_compact', !isclosed && !hasduedate && hasassignees && hasmeta);
    }

    /**
     * Show modal form to edit card details.
     * @param {*} event
     */
    _editDetails(event) {
        event.preventDefault();

        const modalForm = new ModalForm({
            formClass: "mod_kanbanlearning\\form\\edit_card_form",
            args: {
                id: this.id,
                boardid: this.boardid,
                cmid: this.cmid,
                groupid: this.groupid,
                userid: this.userid
            },
            modalConfig: {title: getString('editcard', 'mod_kanbanlearning')},
            returnFocus: this.getElement(),
        });
        this.addEventListener(modalForm, modalForm.events.FORM_SUBMITTED, this._updateCard);
        modalForm.show();
    }

    /**
     * Dispatch an event to update card data from the detail modal.
     * @param {*} event
     */
    _updateCard(event) {
        this.reactive.dispatch('processUpdates', event.detail);
    }

    /**
     * Update relative time.
     * @param {int} timestamp
     * @returns {string}
     */
    updateRelativeTime(timestamp) {
        let elapsed = new Date(timestamp) - new Date();
        for (var u in this._units) {
            if (Math.abs(elapsed) > this._units[u] || u == 'second') {
                return this.rtf.format(Math.round(elapsed / this._units[u]), u);
            }
        }
        return '';
    }

    /**
     * Format due date as the final card date.
     * @param {int} timestamp
     * @returns {string}
     */
    formatDueDate(timestamp) {
        const lang = this.reactive.state.common.lang || 'pt-BR';
        return new Intl.DateTimeFormat(lang, {
            day: '2-digit',
            month: '2-digit',
        }).format(new Date(timestamp));
    }

    /**
     * Format due date for tooltip using an absolute date.
     * @param {int} timestamp
     * @returns {string}
     */
    formatDueDateTooltip(timestamp) {
        const lang = this.reactive.state.common.lang || 'pt-BR';
        return new Intl.DateTimeFormat(lang, {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
        }).format(new Date(timestamp));
    }

    /**
     * Format completion date for tooltip.
     * @param {int} timestamp Timestamp in seconds.
     * @returns {string}
     */
    formatCompletedAtTooltip(timestamp) {
        const lang = this.reactive.state.common.lang || 'pt-BR';
        return new Intl.DateTimeFormat(lang, {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        }).format(new Date(timestamp * 1000));
    }

    /**
     * Update completed checkmark tooltip from card state/history timestamp.
     */
    _updateCompletionIndicatorTooltip() {
        const card = this.getElement();
        if (!card) {
            return;
        }
        const indicator = card.querySelector(selectors.COMPLETIONINDICATOR);
        if (!indicator) {
            return;
        }
        const fallback = indicator.dataset.completedFallback || 'Completed';
        if (!card.classList.contains('mod_kanbanlearning_closed')) {
            indicator.setAttribute('title', fallback);
            return;
        }
        const historyenabled = !!(this.reactive?.state?.common?.history);
        if (!historyenabled) {
            indicator.setAttribute('title', fallback);
            return;
        }
        const completedat = parseInt(card.dataset.completedat || '0', 10) || 0;
        let completedline = fallback;
        if (completedat > 0) {
            const label = indicator.dataset.completedLabel || fallback;
            completedline = `${label}: ${this.formatCompletedAtTooltip(completedat)}`;
        }
        const duedateelement = card.querySelector(selectors.DUEDATE);
        const duedate = parseInt(duedateelement?.dataset?.date || '0', 10) || 0;
        if (duedate > 0) {
            const plannedlabel = indicator.dataset.plannedLabel || 'Planned for';
            const plannedline = `${plannedlabel}: ${this.formatCompletedAtTooltip(duedate)}`;
            indicator.setAttribute('title', `${plannedline}\n${completedline}`);
            return;
        }
        indicator.setAttribute('title', completedline);
    }

    /**
     * Format due date using relative time.
     * @param {int} timestamp
     * @returns {string}
     */
    formatRelativeDueDate(timestamp) {
        const relative = this.updateRelativeTime(timestamp);
        const lang = this.reactive.state.common.lang || navigator.language;

        if (lang.toLowerCase().startsWith('en') && timestamp >= new Date().getTime()) {
            return `Due ${relative}`;
        }

        return relative;
    }

    /**
     * Format due date using relative time and absolute tooltip.
     */
    _dueDateFormat() {
        const element = this.getElement(selectors.DUEDATE);
        const card = this.getElement();
        let text = element.querySelector('.mod_kanbanlearning_duedate_text');
        const duedate = element.dataset.date * 1000;

        if (duedate > 0) {
            card.classList.add('mod_kanbanlearning_hasduedate');
            const overdue = duedate < new Date().getTime();
            if (!text) {
                element.innerHTML = '<span class="mod_kanbanlearning_duedate_icon"></span>' +
                    '<span class="mod_kanbanlearning_duedate_text"></span>';
                text = element.querySelector('.mod_kanbanlearning_duedate_text');
            }
            const icon = element.querySelector('.mod_kanbanlearning_duedate_icon');
            if (icon) {
                icon.innerHTML = overdue
                    ? '<i class="icon fa fa-exclamation-circle fa-fw" aria-hidden="true"></i>'
                    : '<i class="icon fa-regular fa-calendar-days fa-fw" aria-hidden="true"></i>';
            }
            if (text) {
                text.innerHTML = this.formatRelativeDueDate(duedate);
            } else {
                element.innerHTML = this.formatRelativeDueDate(duedate);
            }
            element.setAttribute('title', this.formatDueDateTooltip(duedate));
            if (overdue) {
                element.classList.add('mod_kanbanlearning_overdue');
            } else {
                element.classList.remove('mod_kanbanlearning_overdue');
            }
        } else {
            card.classList.remove('mod_kanbanlearning_hasduedate');
            element.innerHTML = '';
        }
    }

    /**
     * Dispatch event to duplicate this card.
     * @param {*} event Click event.
     */
    _duplicateCard(event) {
        let target = event.target.closest(selectors.DUPLICATE);
        let data = Object.assign({}, target.dataset);
        this.reactive.dispatch('duplicateCard', data.id);
    }
}
