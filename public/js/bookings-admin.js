const hookBookingsAdmin = async () => {
    const sectionEl = document.querySelector('.bookings-admin');
    const listEl = document.getElementById('bookings-list');
    const templateEl = document.getElementById('booking-card-template');
    const cardsViewEl = document.getElementById('bookings-cards-view');
    const tableListEl = document.getElementById('bookings-table-list');
    const tableWrapEl = document.getElementById('bookings-table-wrap');
    const viewControlsEl = document.getElementById('bookings-view-controls');
    const cardsButtonEl = document.getElementById('bookings-cards-button');
    const tableButtonEl = document.getElementById('bookings-table-button');
    const loadingEl = document.getElementById('bookings-loading');
    const emptyEl = document.getElementById('bookings-empty');
    const errorEl = document.getElementById('bookings-error');
    const retryEl = document.getElementById('bookings-retry');
    const actionErrorEl = document.getElementById('bookings-action-error');
    const dialogEl = document.getElementById('booking-edit-dialog');
    const editFormEl = document.getElementById('booking-edit-form');
    const editIdEl = document.getElementById('edit-booking-id');
    const addPassengerEl = document.getElementById("add-passenger");
    const editPassengersEl = document.getElementById('edit-passengers');
    const editErrorEl = document.getElementById('edit-error');
    const editCancelEl = document.getElementById('edit-cancel');

    if (!sectionEl || !listEl || !templateEl || !cardsViewEl || !tableListEl || !tableWrapEl
        || !viewControlsEl || !cardsButtonEl || !tableButtonEl
        || !loadingEl || !emptyEl || !errorEl || !actionErrorEl || !dialogEl || !editFormEl
        || !editIdEl ||!addPassengerEl || !editPassengersEl || !editErrorEl || !editCancelEl) {
        return;
    }

    //endpoint
    const endpoint = sectionEl.dataset.endpoint || "/api/boonkings";

    let activeView = 'cards';
    let currentBookings = [];
    let editingId = null;

    const setView = (view) => {
        activeView = view;
        cardsViewEl.hidden = view !== 'cards';
        tableWrapEl.hidden = view !== 'table';
        cardsButtonEl.setAttribute('aria-pressed', String(view === 'cards'));
        tableButtonEl.setAttribute('aria-pressed', String(view === 'table'));
    };

    const setState = (state) => {
        loadingEl.hidden = state !== 'loading';
        emptyEl.hidden = state !== 'empty';
        errorEl.hidden = state !== 'error';
        viewControlsEl.hidden = state !== 'loaded';
        if (state === 'loaded') {
            setView(activeView);
        } else {
            cardsViewEl.hidden = true;
            tableWrapEl.hidden = true;
        }
    };

    const showActionError = (message) => {
      actionErrorEl.textContent = message;
      actionErrorEl.hidden = !message;
    }

    const handleApiError = async (response, fallbackMessage) => {
      if (response.status === 401) {
        window.location.href = "/login"; //login page
        return true;
      }

      if (!response.ok) {
        let message = fallbackMessage;
        try {
          const body = await response.json();
          message = body.error || body.message || fallbackMessage;
        } catch (e) {
          console.error(e);
        }

        showActionError(message);
        return true;
      }

      return false;
    }

    const addCell = (row, value) => {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.appendChild(cell);
    };

    const formatDate = (value) => {
        if (!value) {
            return 'Not available';
        }

        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? 'Not available' : date.toLocaleString();
    };

    const makeButton = (label, action, onClick) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.dataset.action = action;
      button.addEventListener("click", onClick);
      return button;
    }

    //delete booking
    const deleteBooking = async (booking) => {
      if (!window.confirm(`Delete booking ${booking.id}?`)) {
        return;
      }

      showActionError("");

      try {
        const response = await fetch(`/api/bookings/${encodeURIComponent(booking.id)}`, {
          method: "DELETE"
        });

        if (await handleApiError(response, "Unable to delete the booking")) {
          return;
        }

        await loadBookings(false);
      } catch (e) {
        console.error("Error deleting booking", e);
        showActionError("Unable to delete booking");
      }

    }

  //edit bookings - functions
  addPassengerEl.addEventListener("click", () => {
      const passengerForms = document.querySelectorAll("fieldset");
      addPassengerFields({}, parseInt(passengerForms.length))
  });

  const removePassenger = (passengerForm) => {
    const passengers = Array.from(editPassengersEl.querySelectorAll('fieldset'));

    if (!passengers || passengers.length === 1) {
      const message = "The booking should have at least one passenger. Try deleting the booking instead";
      editErrorEl.textContent = message;
      editErrorEl.hidden = false;
      return;
    }

    passengerForm.remove();
    return;
  }

  const addPassengerFields = (passenger, index) => {
      const fieldset = document.createElement("fieldset");
      const legend = document.createElement("legend");

      legend.textContent = `Passenger ${index + 1}`;
      fieldset.appendChild(legend);

      const passengers = Array.from(editPassengersEl.querySelectorAll('fieldset'));
      if (passengers && (index > 0)) {
        const removeBtnContainer = document.createElement("div");
        removeBtnContainer.classList.add("right-button-container");
        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.textContent = "Remove Passenger";
        removeBtn.dataset.action = "delete-passenger";
        removeBtn.addEventListener("click", () => removePassenger(fieldset));
        removeBtnContainer.appendChild(removeBtn);
        fieldset.appendChild(removeBtnContainer);
      }

      //(field, label, type)
      [['firstName', 'First name', 'text'],
      ['lastName', 'Last name', 'text'],
      ['email', 'Email', 'email'],
      ['phone', 'Phone', 'tel']
      ].forEach(([field, label, type]) => {
        const wrapper = document.createElement('label');
        wrapper.textContent = label;
        const input = document.createElement('input');
              input.type = type;
              input.name = field;
              input.value = passenger[field] || '';
              input.required = true;
              wrapper.appendChild(input);
              fieldset.appendChild(wrapper);
      });

      editPassengersEl.appendChild(fieldset);
    }

  const openEditDialog = (booking) => {
      editingId = booking.id;
      editIdEl.textContent = booking.id;
      editPassengersEl.replaceChildren();
      (Array.isArray(booking.passengers) ? booking.passengers : []).forEach(addPassengerFields);
      editErrorEl.hidden = true;
      showActionError('');
      dialogEl.showModal();
  }

    const submitEdit = async (event) => {
      event.preventDefault();
      editErrorEl.hidden = true;

      const passengers = Array.from(editPassengersEl.querySelectorAll('fieldset')).map((fieldset) => ({
        firstName: fieldset.querySelector('[name="firstName"]').value.trim(),
        lastName: fieldset.querySelector('[name="lastName"]').value.trim(),
        email: fieldset.querySelector('[name="email"]').value.trim(),
        phone: fieldset.querySelector('[name="phone"]').value.trim(),
      }));

      if (!passengers) {
        const message = "The booking should have at least one passenger. Try deleting the booking instead";
        editErrorEl.textContent = message;
        editErrorEl.hidden = false;
        return;
      }

      const emptyPassengerFields = passengers.some(passenger =>
          !passenger?.firstName?.trim() ||
          !passenger?.lastName?.trim() ||
          !passenger?.email?.trim() ||
          !passenger?.phone?.trim()
      );

      if (emptyPassengerFields) {
        const message = "Complete the required fields";
        editErrorEl.textContent = message;
        editErrorEl.hidden = false;
        return;
      }

      try {
        const response = await fetch(`/api/bookings/${encodeURIComponent(editingId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ passengers })
          });

        //need authentication
        if (response.status === 401) {
          window.location.href = '/login';
          return;
        }

        //server error
        if (!response.ok) {
          let message = 'Unable to update the booking.';
          try {
            const body = await response.json();
            message = body.error || body.message || message;
          } catch (e) {
            // keep the fallback message
          }
          editErrorEl.textContent = message;
          editErrorEl.hidden = false;
          return;
        }

        dialogEl.close();
        alert("Booking updated successfully!");
        await loadBookings(true);
      } catch (error) {
        console.error('Error updating booking:', error);
        editErrorEl.textContent = 'Unable to update the booking.';
        editErrorEl.hidden = false;
      }
    };

    const renderBookings = (bookings) => {
      currentBookings = bookings;

      if (bookings.length === 0) {
        listEl.replaceChildren();
        tableListEl.replaceChildren();
        setState('empty');
        return;
      }

      const cardsFragment = document.createDocumentFragment();
      const tableFragment = document.createDocumentFragment();

      bookings.forEach((booking) => {
        const card = templateEl.content.cloneNode(true);
        const passengers = Array.isArray(booking.passengers) ? booking.passengers : [];
        const passengerNames = passengers.map((passenger) => (
            [passenger.firstName, passenger.lastName].filter(Boolean).join(' ')
          )).filter(Boolean);
        const passengerSummary = passengerNames.join(', ') || `${passengers.length} passenger(s)`;
        const createdAt = formatDate(booking.createdAt);

        card.querySelector('[data-field="booking-id"]').textContent = booking.id || 'Not available';
        card.querySelector('[data-field="ticket-class"]').textContent = booking.ticketClass || 'Not available';
        card.querySelector('[data-field="trip"]').textContent = booking.tripId || 'Not available';
        card.querySelector('[data-field="schedule"]').textContent = booking.scheduleId || 'Not available';
        card.querySelector('[data-field="travel-day"]').textContent = booking.selectedDay || 'Not available';
        card.querySelector('[data-field="passengers"]').textContent = passengerSummary;
        card.querySelector('[data-field="created"]').textContent = createdAt;
        card.querySelector('[data-action="edit"]')
            .addEventListener('click', () => openEditDialog(booking));
        card.querySelector('[data-action="delete"]')
            .addEventListener('click', () => deleteBooking(booking));
        cardsFragment.appendChild(card);

        const row = document.createElement('tr');
        addCell(row, booking.id || 'Not available');
        addCell(row, booking.tripId || 'Not available');
        addCell(row, booking.scheduleId || 'Not available');
        addCell(row, booking.ticketClass || 'Not available');
        addCell(row, booking.selectedDay || 'Not available');
        addCell(row, passengerSummary);
        addCell(row, createdAt);

        const actionsCell = document.createElement('td');
        actionsCell.append(
          makeButton('Edit', 'edit', () => openEditDialog(booking)),
          makeButton('Delete', 'delete', () => deleteBooking(booking))
        );
        row.appendChild(actionsCell);
            tableFragment.appendChild(row);
        });

        listEl.replaceChildren(cardsFragment);
        tableListEl.replaceChildren(tableFragment);
        setState('loaded');
    };

  const loadBookings = async (showLoading = true) => {
    if (showLoading) { setState('loading') }

    try {
      const response = await fetch(endpoint);

      //need authentication
      if (response.status === 401) {
        //redirect
        window.location.href = '/login';
        return;
      }

      //server error
      if (!response.ok) {
        throw new Error(`Failed to load bookings (${response.status})`);
      }

      const payload = await response.json();
      if (!payload || !Array.isArray(payload.bookings)) {
        throw new Error('The bookings response is invalid.');
      }

      renderBookings(payload.bookings);
    } catch (error) {
      console.error('Error loading bookings:', error);
      setState('error');
    }
  };

  if (retryEl) {
    retryEl.addEventListener('click', () => loadBookings());
  }
  cardsButtonEl.addEventListener('click', () => setView('cards'));
  tableButtonEl.addEventListener('click', () => setView('table'));
  editFormEl.addEventListener('submit', submitEdit);
  editCancelEl.addEventListener('click', () => dialogEl.close());

  await loadBookings();
};

document.addEventListener('DOMContentLoaded', hookBookingsAdmin);
